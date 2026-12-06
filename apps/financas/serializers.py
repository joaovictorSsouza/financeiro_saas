from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.core.api import CampoDoUsuario, validar_com_clean

from .models import (
    AjusteSaldo,
    Categoria,
    ContaFinanceira,
    Ocorrencia,
    Orcamento,
    Recorrencia,
    RegraCategoria,
    Transacao,
)
from .services import saldos
from .services import transacoes as servico
from .services.orcamentos import MESES_REPETIDOS, Faixa, alerta_ao_lancar, repetir_orcamento
from .services.regras import sugerir_regra

CAMPOS_BASE = ("id", "criado_em", "atualizado_em")


class CategoriaSerializer(serializers.ModelSerializer):
    categoria_pai = CampoDoUsuario(Categoria, allow_null=True, required=False)

    class Meta:
        model = Categoria
        fields = (*CAMPOS_BASE, "nome", "icone", "cor", "categoria_pai", "tipo", "ativa")
        read_only_fields = CAMPOS_BASE
        # A unicidade (usuario, nome, pai) é verificada em validate(), com usuario do servidor.
        validators = []

    def validate(self, attrs):
        validar_com_clean(self, attrs, Categoria)
        usuario = self.context["request"].user
        nome = attrs.get("nome", getattr(self.instance, "nome", None))
        pai = attrs.get("categoria_pai", getattr(self.instance, "categoria_pai", None))
        repetida = Categoria.objects.filter(usuario=usuario, nome=nome, categoria_pai=pai)
        if self.instance:
            repetida = repetida.exclude(pk=self.instance.pk)
        if repetida.exists():
            raise serializers.ValidationError({"nome": "Já existe uma categoria com este nome."})
        ativa = attrs.get("ativa", getattr(self.instance, "ativa", True))
        if pai is not None and ativa and not pai.ativa:
            raise serializers.ValidationError(
                {"ativa": "Reative a categoria pai antes de reativar a subcategoria."}
            )
        return attrs

    @transaction.atomic
    def update(self, instance, validated_data):
        mudou_ativa = "ativa" in validated_data and validated_data["ativa"] != instance.ativa
        instance = super().update(instance, validated_data)
        if mudou_ativa and instance.categoria_pai_id is None:
            # Desativar (ou reativar) a pai vale também para as subcategorias.
            instance.subcategorias.update(ativa=instance.ativa, atualizado_em=timezone.now())
        return instance


class ContaFinanceiraSerializer(serializers.ModelSerializer):
    """`saldo_centavos` é o saldo de HOJE: transações agendadas (data futura) ficam de fora.

    Na criação de uma conta manual, o saldo informado é o de hoje: vira a âncora, no início
    de hoje (`data_ancora`). Depois, o saldo só muda por `POST /contas/{id}/ajustar-saldo/`
    (que guarda o histórico): no PATCH, um `saldo_centavos` diferente do atual é recusado.
    Numa conta da Pluggy, o saldo vem do banco."""

    manual = serializers.BooleanField(read_only=True)
    saldo_centavos = serializers.IntegerField(
        required=False,
        help_text=(
            "Saldo de hoje, sem as transações agendadas. Só é gravado na criação; para mudar "
            "depois, use ajustar-saldo."
        ),
    )
    data_ancora = serializers.DateField(
        read_only=True,
        allow_null=True,
        help_text=(
            "Data do último ajuste de saldo (ou da criação): lançamentos com data anterior "
            "já estão no saldo e não o alteram. Nulo: todos os lançamentos contam."
        ),
    )

    class Meta:
        model = ContaFinanceira
        fields = (
            *CAMPOS_BASE,
            "nome",
            "tipo",
            "instituicao",
            "saldo_centavos",
            "data_ancora",
            "limite_centavos",
            "dia_fechamento",
            "dia_vencimento",
            "ativa",
            "manual",
            "conexao_pluggy",
            "pluggy_account_id",
        )
        # Os campos da Pluggy só são preenchidos pela integração (app `bancos`).
        read_only_fields = (*CAMPOS_BASE, "conexao_pluggy", "pluggy_account_id")
        extra_kwargs = {
            "dia_fechamento": {"min_value": 1, "max_value": 31},
            "dia_vencimento": {"min_value": 1, "max_value": 31},
        }

    def _saldo_atual(self, instance) -> int:
        saldo = getattr(instance, "saldo_hoje", None)
        if saldo is None:
            saldo = saldos.saldo_hoje(instance, timezone.localdate())
        return saldo

    def to_representation(self, instance):
        dados = super().to_representation(instance)
        dados["saldo_centavos"] = self._saldo_atual(instance)
        return dados

    def validate_saldo_centavos(self, valor):
        atual = self.instance
        if atual is None or valor == self._saldo_atual(atual):
            return valor
        if not atual.manual:
            raise serializers.ValidationError("O saldo de uma conta conectada vem do banco.")
        raise serializers.ValidationError('Para mudar o saldo, use "Ajustar saldo".')

    def validate(self, attrs):
        modelo = {k: v for k, v in attrs.items() if k != "saldo_centavos"}
        if "tipo" in attrs and attrs["tipo"] != ContaFinanceira.Tipo.CARTAO_CREDITO:
            # Deixou de ser cartão: os dias da fatura não fazem mais sentido.
            modelo.setdefault("dia_fechamento", None)
            modelo.setdefault("dia_vencimento", None)
            attrs.setdefault("dia_fechamento", None)
            attrs.setdefault("dia_vencimento", None)
        validar_com_clean(self, modelo, ContaFinanceira)
        return attrs

    def create(self, validated_data):
        saldo = validated_data.pop("saldo_centavos", 0)
        instancia = ContaFinanceira(**validated_data)
        saldos.ancorar_conta_nova(instancia, saldo, timezone.localdate())
        instancia.save()
        return instancia

    def update(self, instance, validated_data):
        validated_data.pop("saldo_centavos", None)  # igual ao atual (validado acima)
        instance = super().update(instance, validated_data)
        # O saldo anotado na consulta é de antes da mudança: recalcula na resposta.
        instance.__dict__.pop("saldo_hoje", None)
        return instance

    def validate_limite_centavos(self, valor):
        if valor is not None and valor < 0:
            raise serializers.ValidationError("O limite não pode ser negativo.")
        return valor


class RegraCategoriaSerializer(serializers.ModelSerializer):
    categoria = CampoDoUsuario(Categoria)

    class Meta:
        model = RegraCategoria
        fields = (*CAMPOS_BASE, "campo", "operador", "valor", "categoria", "prioridade")
        read_only_fields = CAMPOS_BASE

    def validate_valor(self, valor):
        if not valor.strip():
            raise serializers.ValidationError("Informe o texto da regra.")
        return valor.strip()


class ResultadoAplicarRegrasSerializer(serializers.Serializer):
    alteradas = serializers.IntegerField()


class PreviaRegraSerializer(serializers.Serializer):
    operador = serializers.ChoiceField(
        choices=RegraCategoria.Operador.choices, default=RegraCategoria.Operador.CONTEM
    )
    valor = serializers.CharField(max_length=255)
    categoria = CampoDoUsuario(Categoria, allow_null=True, required=False)

    def validate_valor(self, valor):
        if not valor.strip():
            raise serializers.ValidationError("Informe o texto da regra.")
        return valor.strip()


class ExemploPreviaSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    data = serializers.DateField()
    descricao = serializers.CharField()
    valor_centavos = serializers.IntegerField()
    tipo = serializers.CharField()


class ResultadoPreviaRegraSerializer(serializers.Serializer):
    total = serializers.IntegerField(
        help_text="Transações sem categoria manual (e não divididas) que a regra pegaria."
    )
    mudariam = serializers.IntegerField(
        allow_null=True, help_text="Quantas delas mudariam de categoria (só com `categoria`)."
    )
    exemplos = ExemploPreviaSerializer(many=True)


class ReordenarRegrasSerializer(serializers.Serializer):
    ids = serializers.ListField(
        child=serializers.UUIDField(),
        allow_empty=False,
        help_text="Todas as regras, da que vale primeiro para a última.",
    )


def validar_categoria_para_tipo(categoria, tipo):
    """Saída com categoria de receita é inválida. Entrada com categoria de gasto é estorno."""
    if categoria and tipo == Transacao.Tipo.SAIDA and categoria.tipo == Categoria.Tipo.RECEITA:
        raise serializers.ValidationError(
            {"categoria": "Uma saída não pode ter categoria de receita."}
        )


class AlertaOrcamentoSerializer(serializers.Serializer):
    categoria = serializers.UUIDField()
    nome = serializers.CharField()
    percentual = serializers.FloatField()
    faixa = serializers.ChoiceField(choices=Faixa.CHOICES)


class SugestaoRegraSerializer(serializers.Serializer):
    campo = serializers.CharField()
    operador = serializers.CharField()
    valor = serializers.CharField()
    categoria = serializers.UUIDField()


class ParteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Transacao
        fields = ("id", "descricao", "valor_centavos", "categoria", "observacao")
        read_only_fields = fields


# Numa parte de divisão só dá para mudar estes campos (o resto vem da original).
CAMPOS_EDITAVEIS_NA_PARTE = {"categoria", "descricao", "observacao"}
# Numa transação dividida, estes campos ficam travados até desfazer a divisão.
CAMPOS_TRAVADOS_NA_DIVIDIDA = {"conta", "data", "valor_centavos", "tipo", "categoria"}
# Numa perna de transferência, estes campos são fixos (valor e data valem para as duas).
CAMPOS_TRAVADOS_NA_TRANSFERENCIA = {"tipo", "categoria", "ignorada"}


class TransacaoSerializer(serializers.ModelSerializer):
    conta = CampoDoUsuario(ContaFinanceira)
    categoria = CampoDoUsuario(Categoria, allow_null=True, required=False)
    estorno = serializers.BooleanField(read_only=True)
    partes = ParteSerializer(many=True, read_only=True)
    sugestao_regra = serializers.SerializerMethodField()
    agendada = serializers.SerializerMethodField(
        help_text="Data futura: entra na previsão, mas só mexe no saldo quando a data chegar."
    )
    transferencia_conta = serializers.SerializerMethodField(
        help_text="Numa transferência, a conta da outra perna."
    )
    alerta_orcamento = serializers.SerializerMethodField(
        help_text="Só na resposta da criação: o lançamento fez a categoria passar de 80% "
        "(alerta) ou de 100% (estourado) do orçamento do mês."
    )

    class Meta:
        model = Transacao
        fields = (
            *CAMPOS_BASE,
            "conta",
            "data",
            "descricao",
            "descricao_original",
            "valor_centavos",
            "tipo",
            "categoria",
            "categoria_definida_manualmente",
            "origem",
            "pluggy_transaction_id",
            "status",
            "removida_na_origem_em",
            "parcela_atual",
            "total_parcelas",
            "ignorada",
            "ignorada_definida_manualmente",
            "observacao",
            "estorno",
            "transacao_pai",
            "dividida",
            "partes",
            "sugestao_regra",
            "agendada",
            "transferencia",
            "transferencia_conta",
            "alerta_orcamento",
        )
        read_only_fields = (
            "transferencia",
            *CAMPOS_BASE,
            "descricao_original",
            "categoria_definida_manualmente",
            "origem",
            "pluggy_transaction_id",
            "status",
            "removida_na_origem_em",
            "ignorada_definida_manualmente",
            "transacao_pai",
            "dividida",
        )

    @extend_schema_field(SugestaoRegraSerializer(allow_null=True))
    def get_sugestao_regra(self, obj):
        """Só vem preenchida na resposta da edição que trocou a categoria."""
        return getattr(self, "_sugestao", None) if obj is self.instance else None

    @extend_schema_field(AlertaOrcamentoSerializer(allow_null=True))
    def get_alerta_orcamento(self, obj):
        return getattr(self, "_alerta_orcamento", None) if obj is self.instance else None

    def get_agendada(self, obj) -> bool:
        hoje = self.context.get("hoje") or timezone.localdate()
        return obj.data > hoje

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_transferencia_conta(self, obj):
        if not obj.transferencia:
            return None
        if hasattr(obj, "conta_da_outra_perna"):
            return obj.conta_da_outra_perna
        outra = (
            Transacao.objects.filter(usuario_id=obj.usuario_id, transferencia=obj.transferencia)
            .exclude(pk=obj.pk)
            .values_list("conta_id", flat=True)
            .first()
        )
        return outra

    def validate_valor_centavos(self, valor):
        if valor <= 0:
            raise serializers.ValidationError("O valor deve ser positivo (o sentido vai em tipo).")
        return valor

    def validate(self, attrs):
        atual = self.instance
        if atual and atual.transacao_pai_id and set(attrs) - CAMPOS_EDITAVEIS_NA_PARTE:
            raise serializers.ValidationError(
                "Numa parte de divisão só dá para mudar categoria, descrição e observação."
            )
        if atual and atual.transferencia:
            travados = {
                c
                for c in CAMPOS_TRAVADOS_NA_TRANSFERENCIA & set(attrs)
                if attrs[c] != getattr(atual, c)
            }
            if travados:
                raise serializers.ValidationError(
                    "Numa transferência entre contas só dá para mudar valor, data, conta, "
                    "descrição e observação."
                )
        if atual and atual.dividida:
            travados = {
                c for c in CAMPOS_TRAVADOS_NA_DIVIDIDA & set(attrs) if attrs[c] != getattr(atual, c)
            }
            if travados:
                raise serializers.ValidationError(
                    f"Desfaça a divisão para alterar: {', '.join(sorted(travados))}."
                )

        def valor(campo):
            return attrs.get(campo, getattr(atual, campo, None))

        validar_categoria_para_tipo(valor("categoria"), valor("tipo"))
        parcela, total = valor("parcela_atual"), valor("total_parcelas")
        if parcela is not None and total is not None and not 1 <= parcela <= total:
            raise serializers.ValidationError(
                {"parcela_atual": "Deve estar entre 1 e o total de parcelas."}
            )
        return attrs

    def create(self, validated_data):
        transacao = servico.criar_transacao(**validated_data)
        hoje = self.context.get("hoje") or timezone.localdate()
        self._alerta_orcamento = alerta_ao_lancar(transacao, hoje)
        return transacao

    def update(self, instance, validated_data):
        categoria_anterior = instance.categoria_id
        instance = servico.atualizar_transacao(instance, **validated_data)
        if "categoria" in validated_data and instance.categoria_id != categoria_anterior:
            self._sugestao = sugerir_regra(instance)
        return instance


class ItemDivisaoSerializer(serializers.Serializer):
    categoria = CampoDoUsuario(Categoria)
    valor_centavos = serializers.IntegerField(min_value=1)
    descricao = serializers.CharField(max_length=255, required=False, allow_blank=True)
    observacao = serializers.CharField(required=False, allow_blank=True)


class DividirSerializer(serializers.Serializer):
    itens = ItemDivisaoSerializer(many=True)

    def validate(self, attrs):
        transacao = self.context["transacao"]
        for item in attrs["itens"]:
            validar_categoria_para_tipo(item["categoria"], transacao.tipo)
        return attrs


class RecorrenciaSerializer(serializers.ModelSerializer):
    categoria = CampoDoUsuario(Categoria)
    conta_padrao = CampoDoUsuario(ContaFinanceira, allow_null=True, required=False)

    class Meta:
        model = Recorrencia
        fields = (
            *CAMPOS_BASE,
            "tipo",
            "nome",
            "valor_previsto_centavos",
            "dia_do_mes",
            "categoria",
            "conta_padrao",
            "inicio",
            "fim",
            "total_parcelas",
            "ativa",
        )
        read_only_fields = CAMPOS_BASE
        extra_kwargs = {
            "valor_previsto_centavos": {"min_value": 1},
            "dia_do_mes": {"min_value": 1, "max_value": 31},
            "total_parcelas": {"min_value": 1},
        }

    def validate(self, attrs):
        def valor(campo):
            return attrs.get(campo, getattr(self.instance, campo, None))

        inicio, fim = valor("inicio"), valor("fim")
        if fim and inicio and fim < inicio:
            raise serializers.ValidationError({"fim": "O fim deve ser depois do início."})
        conta = valor("tipo") == Recorrencia.Tipo.CONTA
        esperado = Categoria.Tipo.GASTO if conta else Categoria.Tipo.RECEITA
        if valor("categoria").tipo != esperado:
            raise serializers.ValidationError(
                {"categoria": f"Use uma categoria de {Categoria.Tipo(esperado).label.lower()}."}
            )
        return attrs


class OcorrenciaSerializer(serializers.ModelSerializer):
    nome = serializers.CharField(source="recorrencia.nome", read_only=True)
    tipo = serializers.CharField(source="recorrencia.tipo", read_only=True)
    categoria = serializers.UUIDField(source="recorrencia.categoria_id", read_only=True)
    status = serializers.SerializerMethodField()

    class Meta:
        model = Ocorrencia
        fields = (
            *CAMPOS_BASE,
            "recorrencia",
            "nome",
            "tipo",
            "categoria",
            "mes_referencia",
            "vencimento",
            "valor_centavos",
            "status",
            "transacao",
            "paga_em",
            "casamento_automatico",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.ChoiceField(choices=Ocorrencia.Status.choices))
    def get_status(self, obj) -> str:
        return getattr(obj, "status_atual", None) or obj.status_em(self.context["hoje"])


class MarcarPagaSerializer(serializers.Serializer):
    transacao = CampoDoUsuario(Transacao, allow_null=True, required=False)
    paga_em = serializers.DateField(required=False)

    def validate_transacao(self, transacao):
        if transacao is None:
            return None
        ocorrencia = self.context["ocorrencia"]
        if transacao.transacao_pai_id:
            raise serializers.ValidationError("Use a transação original, não uma parte.")
        vinculada = Ocorrencia.objects.filter(transacao=transacao).exclude(pk=ocorrencia.pk)
        if vinculada.exists():
            raise serializers.ValidationError("Esta transação já quitou outra ocorrência.")
        esperado = (
            Transacao.Tipo.SAIDA
            if ocorrencia.recorrencia.tipo == Recorrencia.Tipo.CONTA
            else Transacao.Tipo.ENTRADA
        )
        if transacao.tipo != esperado:
            raise serializers.ValidationError(f"A transação deve ser uma {esperado}.")
        return transacao


class OrcamentoSerializer(serializers.ModelSerializer):
    categoria = CampoDoUsuario(Categoria)
    mes_referencia = serializers.DateField(help_text="Qualquer dia do mês; é gravado como o dia 1.")
    repetir = serializers.BooleanField(
        write_only=True,
        required=False,
        default=False,
        help_text=f"Copia o limite para os {MESES_REPETIDOS} meses seguintes que ainda não têm "
        "orçamento desta categoria (não muda os que já existem).",
    )
    meses_repetidos = serializers.SerializerMethodField(
        help_text="Quantos meses seguintes receberam o limite (só com `repetir`)."
    )

    class Meta:
        model = Orcamento
        fields = (
            *CAMPOS_BASE,
            "categoria",
            "mes_referencia",
            "limite_centavos",
            "repetir",
            "meses_repetidos",
        )
        read_only_fields = CAMPOS_BASE
        extra_kwargs = {"limite_centavos": {"min_value": 1}}

    def validate_mes_referencia(self, valor):
        return valor.replace(day=1)

    def validate_categoria(self, categoria):
        if categoria.tipo != Categoria.Tipo.GASTO:
            raise serializers.ValidationError("Orçamento só para categorias de gasto.")
        return categoria

    def validate(self, attrs):
        categoria = attrs.get("categoria", getattr(self.instance, "categoria", None))
        mes = attrs.get("mes_referencia", getattr(self.instance, "mes_referencia", None))
        repetido = Orcamento.objects.filter(
            usuario=self.context["request"].user, categoria=categoria, mes_referencia=mes
        )
        if self.instance:
            repetido = repetido.exclude(pk=self.instance.pk)
        if repetido.exists():
            raise serializers.ValidationError(
                {"categoria": "Já existe orçamento para esta categoria neste mês."}
            )
        return attrs

    def get_meses_repetidos(self, obj) -> int:
        return getattr(self, "_meses_repetidos", 0) if obj is self.instance else 0

    @transaction.atomic
    def create(self, validated_data):
        repetir = validated_data.pop("repetir", False)
        orcamento = super().create(validated_data)
        if repetir:
            self._meses_repetidos = repetir_orcamento(orcamento)
        return orcamento

    @transaction.atomic
    def update(self, instance, validated_data):
        repetir = validated_data.pop("repetir", False)
        orcamento = super().update(instance, validated_data)
        if repetir:
            self._meses_repetidos = repetir_orcamento(orcamento)
        return orcamento


class TransferenciaSerializer(serializers.Serializer):
    """Transferência entre contas próprias. Para pagar a fatura, o destino é o cartão."""

    origem = CampoDoUsuario(ContaFinanceira)
    destino = CampoDoUsuario(ContaFinanceira)
    valor_centavos = serializers.IntegerField(min_value=1)
    data = serializers.DateField()
    descricao = serializers.CharField(max_length=255, required=False, allow_blank=True)
    observacao = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        if attrs["origem"].pk == attrs["destino"].pk:
            raise serializers.ValidationError(
                {"destino": "A conta de origem e a de destino precisam ser diferentes."}
            )
        if attrs["origem"].cartao:
            raise serializers.ValidationError(
                {"origem": "A origem não pode ser um cartão de crédito."}
            )
        return attrs


class TransferenciaCriadaSerializer(serializers.Serializer):
    saida = TransacaoSerializer()
    entrada = TransacaoSerializer()


class AjustarSaldoSerializer(serializers.Serializer):
    saldo_centavos = serializers.IntegerField(
        help_text="O saldo real de hoje, como está no banco (centavos; negativo é permitido)."
    )


class AjusteSaldoSerializer(serializers.ModelSerializer):
    diferenca_centavos = serializers.IntegerField(read_only=True)

    class Meta:
        model = AjusteSaldo
        fields = (
            "id",
            "criado_em",
            "conta",
            "data",
            "saldo_anterior_centavos",
            "saldo_novo_centavos",
            "diferenca_centavos",
        )
        read_only_fields = fields


class FaturaSerializer(serializers.Serializer):
    """Fatura do cartão (projetada). Sem os dias de fechamento e vencimento, o app considera
    o mês civil (fecha e vence no último dia do mês)."""

    conta = serializers.UUIDField()
    fechamento = serializers.DateField()
    vencimento = serializers.DateField()
    valor_centavos = serializers.IntegerField()
    fechada = serializers.BooleanField(help_text="Já fechou (o valor não muda mais com compras).")
    dias_configurados = serializers.BooleanField()
