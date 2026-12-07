import datetime

from django.db.models import Case, CharField, F, OuterRef, Prefetch, Q, Subquery, Value, When
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.api import Conflito, DoUsuarioSomenteLeituraViewSet, DoUsuarioViewSet

from . import filtros, serializers
from .datas import parse_mes
from .models import (
    Categoria,
    ContaFinanceira,
    Ocorrencia,
    Orcamento,
    Recorrencia,
    RegraCategoria,
    Transacao,
)
from .services import casamento, saldos
from .services import transacoes as servico_transacoes
from .services.categorias import mensagem_categoria_em_uso
from .services.exportacao import gerar_csv, periodo_da_exportacao
from .services.ocorrencias import sincronizar_recorrencia
from .services.regras import aplicar_regras_em_lote, previa_regra, reordenar_regras
from .services.transferencias import TransferenciaInvalida, criar_transferencia


class CategoriaViewSet(DoUsuarioViewSet):
    """Categorias. Desativar a pai desativa (e reativar reativa) as subcategorias. Categoria
    em uso (transações, contas fixas ou subcategorias) não é apagada: 409, desative-a.
    Apagar leva junto as regras e os orçamentos dela."""

    model = Categoria
    serializer_class = serializers.CategoriaSerializer
    filterset_class = filtros.CategoriaFiltro
    mensagem_protegido = "Categoria usada em contas fixas: desative-a em vez de apagar."

    def get_queryset(self):
        return super().get_queryset().select_related("categoria_pai")

    def perform_destroy(self, instance):
        mensagem = mensagem_categoria_em_uso(instance)
        if mensagem:
            raise Conflito(mensagem)
        super().perform_destroy(instance)


class ContaFinanceiraViewSet(DoUsuarioViewSet):
    """Contas. `saldo_centavos` é o saldo de hoje (sem as transações agendadas)."""

    model = ContaFinanceira
    serializer_class = serializers.ContaFinanceiraSerializer
    filterset_class = filtros.ContaFinanceiraFiltro
    mensagem_protegido = "A conta tem transações: desative-a em vez de apagar."

    def get_queryset(self):
        return saldos.com_saldo(super().get_queryset(), timezone.localdate())

    @extend_schema(responses={200: serializers.FaturaSerializer, 204: None})
    @action(detail=True, methods=["get"])
    def fatura(self, request, pk=None):
        """A próxima fatura do cartão (a que vence de hoje em diante), para o "Pagar fatura".
        204 se a conta não é cartão."""
        from apps.dashboard.projecao import Planejamento

        conta = self.get_object()
        if not conta.cartao:
            return Response(status=204)
        hoje = timezone.localdate()
        planejamento = Planejamento(request.user, hoje, hoje, hoje + datetime.timedelta(days=62))
        fatura = planejamento.proxima_fatura(conta.pk)
        if fatura is None:
            return Response(status=204)
        return Response(serializers.FaturaSerializer(vars(fatura)).data)

    @extend_schema(
        request=serializers.AjustarSaldoSerializer,
        responses={200: serializers.ContaFinanceiraSerializer},
    )
    @action(detail=True, methods=["post"], url_path="ajustar-saldo")
    def ajustar_saldo(self, request, pk=None):
        """Informa o saldo real de hoje de uma conta manual. A âncora passa a ser o início de
        hoje (lançamentos com data anterior deixam de mudar o saldo atual), nenhuma transação
        é apagada e o ajuste vai para o histórico. Devolve a conta com o saldo novo."""
        conta = self.get_object()
        dados = serializers.AjustarSaldoSerializer(data=request.data)
        dados.is_valid(raise_exception=True)
        try:
            saldo = dados.validated_data["saldo_centavos"]
            saldos.ajustar_saldo(conta, saldo, timezone.localdate())
        except saldos.SaldoDaPluggy as erro:
            raise drf_serializers.ValidationError({"saldo_centavos": [str(erro)]}) from erro
        conta = self.get_queryset().get(pk=conta.pk)
        return Response(self.get_serializer(conta).data)

    @extend_schema(responses=serializers.AjusteSaldoSerializer(many=True))
    @action(detail=True, methods=["get"])
    def ajustes(self, request, pk=None):
        """Histórico dos ajustes de saldo da conta, do mais recente para o mais antigo."""
        conta = self.get_object()
        ajustes = conta.ajustes_saldo.filter(usuario=request.user)
        return Response(serializers.AjusteSaldoSerializer(ajustes, many=True).data)


class RegraCategoriaViewSet(DoUsuarioViewSet):
    model = RegraCategoria
    serializer_class = serializers.RegraCategoriaSerializer
    filterset_class = filtros.RegraCategoriaFiltro

    def get_queryset(self):
        return super().get_queryset().select_related("categoria")

    @extend_schema(request=None, responses=serializers.ResultadoAplicarRegrasSerializer)
    @action(detail=False, methods=["post"])
    def aplicar(self, request):
        """Reaplica as regras em todas as transações sem categoria manual (as categorias
        escolhidas pelo usuário nunca mudam)."""
        return Response({"alteradas": aplicar_regras_em_lote(request.user)})

    @extend_schema(
        request=serializers.PreviaRegraSerializer,
        responses=serializers.ResultadoPreviaRegraSerializer,
    )
    @action(detail=False, methods=["post"])
    def previa(self, request):
        """Quantas transações existentes a regra pegaria, sem gravar nada."""
        entrada = serializers.PreviaRegraSerializer(
            data=request.data, context=self.get_serializer_context()
        )
        entrada.is_valid(raise_exception=True)
        return Response(previa_regra(request.user, **entrada.validated_data))

    @extend_schema(request=serializers.ReordenarRegrasSerializer, responses={204: None})
    @action(detail=False, methods=["post"])
    def reordenar(self, request):
        """Define a ordem das regras: a primeira da lista vale primeiro (maior prioridade)."""
        entrada = serializers.ReordenarRegrasSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        try:
            reordenar_regras(request.user, entrada.validated_data["ids"])
        except ValueError as erro:
            raise drf_serializers.ValidationError({"ids": str(erro)}) from erro
        return Response(status=204)


class TransacaoViewSet(DoUsuarioViewSet):
    """Transações. Por padrão a lista mostra as partes de uma divisão no lugar da
    original (use `?incluir_divididas=true` para ver as originais também)."""

    model = Transacao
    serializer_class = serializers.TransacaoSerializer
    filterset_class = filtros.TransacaoFiltro

    def get_queryset(self):
        outra_perna = Transacao.objects.filter(
            usuario=OuterRef("usuario"), transferencia=OuterRef("transferencia")
        ).exclude(pk=OuterRef("pk"))
        return (
            super()
            .get_queryset()
            .select_related("categoria")
            .prefetch_related(Prefetch("partes", queryset=Transacao.objects.order_by("criado_em")))
            .annotate(
                conta_da_outra_perna=Subquery(
                    outra_perna.filter(transferencia__isnull=False).values("conta")[:1]
                )
            )
        )

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "hoje": timezone.localdate()}

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        # Só na listagem: o detalhe da original dividida continua acessível.
        incluir = self.request.query_params.get("incluir_divididas", "").lower()
        if self.action == "list" and incluir not in ("true", "1"):
            queryset = queryset.filter(dividida=False)
        return queryset

    @extend_schema(
        parameters=[
            OpenApiParameter("mes", str, description="AAAA-MM (ou use inicio e fim)"),
            OpenApiParameter("inicio", str, description="AAAA-MM-DD"),
            OpenApiParameter("fim", str, description="AAAA-MM-DD"),
        ],
        responses={(200, "text/csv"): OpenApiTypes.BINARY},
        filters=False,
    )
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def exportar(self, request):
        """CSV das transações de um período (`?mes=` ou `?inicio=&fim=`), como na listagem
        padrão (as partes de uma divisão no lugar da original). Separador `;`, UTF-8 com BOM,
        datas dd/mm/aaaa e valor em reais com vírgula (negativo nas saídas)."""
        inicio, fim, nome = periodo_da_exportacao(request.query_params)
        transacoes = (
            Transacao.objects.filter(
                usuario=request.user, dividida=False, data__gte=inicio, data__lte=fim
            )
            .select_related("conta", "categoria__categoria_pai")
            .order_by("data", "criado_em")
        )
        resposta = HttpResponse(gerar_csv(transacoes), content_type="text/csv; charset=utf-8")
        resposta["Content-Disposition"] = f'attachment; filename="{nome}"'
        return resposta

    def perform_destroy(self, instance):
        if instance.transacao_pai_id:
            raise Conflito("Para apagar uma parte, desfaça a divisão da transação original.")
        servico_transacoes.excluir_transacao(instance)

    @extend_schema(
        request=serializers.DividirSerializer,
        responses={200: serializers.TransacaoSerializer},
        methods=["POST"],
    )
    @extend_schema(
        request=None, responses={200: serializers.TransacaoSerializer}, methods=["DELETE"]
    )
    @action(detail=True, methods=["post", "delete"])
    def dividir(self, request, pk=None):
        """POST divide a transação em partes com categorias diferentes (a soma deve dar o
        valor da original). DELETE desfaz a divisão."""
        transacao = self.get_object()
        if request.method == "DELETE":
            servico_transacoes.desfazer_divisao(transacao)
        else:
            entrada = serializers.DividirSerializer(
                data=request.data, context={**self.get_serializer_context(), "transacao": transacao}
            )
            entrada.is_valid(raise_exception=True)
            try:
                servico_transacoes.dividir_transacao(transacao, entrada.validated_data["itens"])
            except servico_transacoes.DivisaoInvalida as erro:
                raise drf_serializers.ValidationError({"itens": str(erro)}) from erro
        return Response(self.get_serializer(self.get_queryset().get(pk=transacao.pk)).data)


class TransferenciaView(APIView):
    """Transferência entre contas próprias. Para pagar a fatura, o destino é o cartão.
    Cria a saída na origem e a entrada no destino, ligadas e ignoradas (não contam como
    despesa nem receita). Com data futura, as duas ficam agendadas."""

    @extend_schema(
        request=serializers.TransferenciaSerializer,
        responses={201: serializers.TransferenciaCriadaSerializer},
        tags=["transacoes"],
    )
    def post(self, request):
        entrada = serializers.TransferenciaSerializer(
            data=request.data, context={"request": request}
        )
        entrada.is_valid(raise_exception=True)
        try:
            saida, chegada = criar_transferencia(request.user, **entrada.validated_data)
        except TransferenciaInvalida as erro:
            raise drf_serializers.ValidationError(str(erro)) from erro
        contexto = {"request": request, "hoje": timezone.localdate()}
        dados = {
            "saida": serializers.TransacaoSerializer(saida, context=contexto).data,
            "entrada": serializers.TransacaoSerializer(chegada, context=contexto).data,
        }
        return Response(dados, status=201)


def mes_da_query(request):
    """`?mes=AAAA-MM` → date do dia 1 (padrão: mês atual). Inválido → 400."""
    valor = request.query_params.get("mes")
    if not valor:
        return timezone.localdate().replace(day=1)
    try:
        return parse_mes(valor)
    except ValueError as erro:
        raise drf_serializers.ValidationError({"mes": str(erro)}) from erro


class RecorrenciaViewSet(DoUsuarioViewSet):
    """Contas e receitas fixas. Criar gera a ocorrência do mês atual; editar atualiza as
    previstas do mês atual em diante; desativar ou definir fim apaga as previstas futuras."""

    model = Recorrencia
    serializer_class = serializers.RecorrenciaSerializer
    filterset_class = filtros.RecorrenciaFiltro

    def perform_create(self, serializer):
        super().perform_create(serializer)
        sincronizar_recorrencia(serializer.instance)

    def perform_update(self, serializer):
        super().perform_update(serializer)
        sincronizar_recorrencia(serializer.instance)

    def perform_destroy(self, instance):
        if instance.ocorrencias.filter(status=Ocorrencia.Status.PAGA).exists():
            raise Conflito("A recorrência tem ocorrências pagas: desative-a em vez de apagar.")
        instance.delete()


class OcorrenciaViewSet(DoUsuarioSomenteLeituraViewSet):
    """Ocorrências do mês (`?mes=AAAA-MM`, padrão: o atual). A listagem sempre gera as
    ocorrências que faltam no mês (idempotente). O status "atrasada" é calculado."""

    model = Ocorrencia
    serializer_class = serializers.OcorrenciaSerializer
    filterset_class = filtros.OcorrenciaFiltro

    def get_queryset(self):
        hoje = timezone.localdate()
        return (
            super()
            .get_queryset()
            .select_related("recorrencia")
            .annotate(
                status_atual=Case(
                    When(
                        status=Ocorrencia.Status.PREVISTA,
                        vencimento__lt=hoje,
                        then=Value(Ocorrencia.Status.ATRASADA),
                    ),
                    # Quitada por uma transação de data futura: ainda não saiu da conta.
                    When(
                        Q(status=Ocorrencia.Status.PAGA, transacao__data__gt=hoje),
                        then=Value(Ocorrencia.Status.AGENDADA),
                    ),
                    default=F("status"),
                    output_field=CharField(),
                )
            )
        )

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "hoje": timezone.localdate()}

    @extend_schema(
        parameters=[
            OpenApiParameter("mes", str, description="Mês no formato AAAA-MM (padrão: atual)")
        ]
    )
    def list(self, request, *args, **kwargs):
        mes = mes_da_query(request)
        casamento.preparar_mes(request.user, mes)
        self.mes = mes
        return super().list(request, *args, **kwargs)

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        if self.action == "list":
            queryset = queryset.filter(mes_referencia=self.mes)
        return queryset

    def _resposta(self, ocorrencia):
        return Response(self.get_serializer(self.get_queryset().get(pk=ocorrencia.pk)).data)

    @extend_schema(
        request=serializers.MarcarPagaSerializer, responses=serializers.OcorrenciaSerializer
    )
    @action(detail=True, methods=["post"], url_path="marcar-paga")
    def marcar_paga(self, request, pk=None):
        """Marca como paga (ou recebida). Opcional: `transacao` que quitou e `paga_em`."""
        ocorrencia = self.get_object()
        entrada = serializers.MarcarPagaSerializer(
            data=request.data, context={**self.get_serializer_context(), "ocorrencia": ocorrencia}
        )
        entrada.is_valid(raise_exception=True)
        casamento.marcar_paga(
            ocorrencia,
            transacao_=entrada.validated_data.get("transacao"),
            paga_em=entrada.validated_data.get("paga_em"),
        )
        return self._resposta(ocorrencia)

    @extend_schema(request=None, responses=serializers.OcorrenciaSerializer)
    @action(detail=True, methods=["post"])
    def desmarcar(self, request, pk=None):
        """Volta para prevista. Essa ocorrência deixa de ser casada automaticamente."""
        ocorrencia = self.get_object()
        casamento.desmarcar(ocorrencia)
        return self._resposta(ocorrencia)


class OrcamentoViewSet(DoUsuarioViewSet):
    model = Orcamento
    serializer_class = serializers.OrcamentoSerializer
    filterset_class = filtros.OrcamentoFiltro

    def get_queryset(self):
        return super().get_queryset().select_related("categoria")
