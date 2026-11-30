from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.financas.datas import parse_mes
from apps.financas.services.orcamentos import progresso_do_mes

from . import serializers, services
from .analises import PERIODOS, analises

MAX_MESES_EVOLUCAO = 24


def _mes(request, parametro="mes"):
    valor = request.query_params.get(parametro)
    if not valor:
        return timezone.localdate().replace(day=1)
    try:
        return parse_mes(valor)
    except ValueError as erro:
        raise drf_serializers.ValidationError({parametro: str(erro)}) from erro


class ResumoView(APIView):
    """Resumo do mês. Valores em centavos. `fim_do_mes` traz quanto vai sobrar (projetado no
    mês atual ou futuro; real nos meses passados) e `proximos_meses` a projeção dos 3
    seguintes. `proximas_contas` é sempre relativo a hoje (próximos 7 dias)."""

    @extend_schema(
        parameters=[OpenApiParameter("mes", str, description="AAAA-MM (padrão: mês atual)")],
        responses=serializers.ResumoSerializer,
        tags=["dashboard"],
    )
    def get(self, request):
        dados = services.resumo(request.user, _mes(request))
        return Response(serializers.ResumoSerializer(dados).data)


class EvolucaoView(APIView):
    """Receitas e despesas dos últimos N meses (do mais antigo ao mais recente)."""

    @extend_schema(
        parameters=[
            OpenApiParameter("meses", int, description=f"1 a {MAX_MESES_EVOLUCAO} (padrão: 6)"),
            OpenApiParameter("ate", str, description="Último mês, AAAA-MM (padrão: atual)"),
        ],
        responses=serializers.EvolucaoMesSerializer(many=True),
        tags=["dashboard"],
    )
    def get(self, request):
        try:
            meses = int(request.query_params.get("meses", 6))
        except ValueError:
            meses = 0
        if not 1 <= meses <= MAX_MESES_EVOLUCAO:
            raise drf_serializers.ValidationError(
                {"meses": f"Informe um número de 1 a {MAX_MESES_EVOLUCAO}."}
            )
        dados = services.evolucao(request.user, _mes(request, "ate"), meses)
        return Response(serializers.EvolucaoMesSerializer(dados, many=True).data)


class FimDoMesView(APIView):
    """O que entrou no cálculo do fim do mês: o detalhamento, as transações agendadas, as
    ocorrências previstas (com as atrasadas de meses anteriores, no mês atual) e as faturas
    que vencem no mês."""

    @extend_schema(
        parameters=[OpenApiParameter("mes", str, description="AAAA-MM (padrão: mês atual)")],
        responses=serializers.FimDoMesSerializer,
        tags=["dashboard"],
    )
    def get(self, request):
        dados = services.fim_do_mes(request.user, _mes(request))
        return Response(serializers.FimDoMesSerializer(dados).data)


class OrcamentosView(APIView):
    """Orçamentos do mês com o gasto realizado e o previsto (a tela de orçamentos), do mais
    perto do limite. A faixa usa o realizado."""

    @extend_schema(
        parameters=[OpenApiParameter("mes", str, description="AAAA-MM (padrão: mês atual)")],
        responses=serializers.OrcamentoResumoSerializer(many=True),
        tags=["dashboard"],
    )
    def get(self, request):
        dados = progresso_do_mes(request.user, _mes(request), timezone.localdate())
        return Response(serializers.OrcamentoResumoSerializer(dados, many=True).data)


class AnalisesView(APIView):
    """Gastos realizados do período (mês, 6 meses ou ano até `ate`) comparados ao anterior,
    com a frase de resumo, a evolução de 12 meses por categoria, onde mais gasto, os maiores
    gastos e as assinaturas detectadas. Agendadas (data futura) não entram. "Ano" vai de
    janeiro até `ate`, comparado ao mesmo intervalo do ano anterior."""

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "periodo", str, enum=list(PERIODOS), description="mes (padrão), 6meses ou ano"
            ),
            OpenApiParameter("ate", str, description="Último mês, AAAA-MM (padrão: atual)"),
        ],
        responses=serializers.AnalisesSerializer,
        tags=["dashboard"],
    )
    def get(self, request):
        periodo = request.query_params.get("periodo", "mes")
        if periodo not in PERIODOS:
            raise drf_serializers.ValidationError({"periodo": "Use mes, 6meses ou ano."})
        dados = analises(request.user, periodo, _mes(request, "ate"), timezone.localdate())
        return Response(serializers.AnalisesSerializer(dados).data)
