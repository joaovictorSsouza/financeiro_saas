"""Orçamentos: gasto realizado x previsto por categoria, faixas e o aviso do lançamento.

- Realizado: saídas com data <= hoje - estornos, mais as contas fixas marcadas como pagas sem
  transação ("só marcar"), pelo valor da ocorrência.
- Previsto: agendadas do mês (data > hoje) + contas fixas não pagas do mês. Mês passado não
  tem previsto.
- Orçamento de uma categoria pai inclui as subcategorias. As faixas usam o realizado.
"""

import datetime
from collections import defaultdict
from dataclasses import dataclass, field

from django.db import transaction
from django.db.models import F, Q, Sum
from django.db.models.functions import Coalesce

from apps.financas.datas import primeiro_dia, somar_meses, ultimo_dia
from apps.financas.models import Categoria, Ocorrencia, Orcamento, Recorrencia, Transacao

ALERTA = 80
ESTOURADO = 100
MESES_REPETIDOS = 11


class Faixa:
    NORMAL = "normal"
    ALERTA = "alerta"
    ESTOURADO = "estourado"

    CHOICES = [(NORMAL, "normal"), (ALERTA, "alerta"), (ESTOURADO, "estourado")]


def faixa(percentual: float | None) -> str:
    if percentual is None or percentual < ALERTA:
        return Faixa.NORMAL
    return Faixa.ESTOURADO if percentual >= ESTOURADO else Faixa.ALERTA


def percentual(parte: int, total: int) -> float | None:
    return round(parte * 100 / total, 1) if total else None


@dataclass
class GastosDoMes:
    """{categoria_id ou None: centavos}, por categoria exata."""

    realizado: dict = field(default_factory=lambda: defaultdict(int))
    previsto: dict = field(default_factory=lambda: defaultdict(int))


def sinal_de_gasto(tipo: str, tipo_categoria: str | None) -> int:
    """+1 para saída, -1 para estorno (entrada com categoria de gasto), 0 para receita."""
    if tipo == Transacao.Tipo.SAIDA:
        return 1
    return -1 if tipo_categoria == Categoria.Tipo.GASTO else 0


def gastos_do_mes(usuario, mes: datetime.date, hoje: datetime.date) -> GastosDoMes:
    """Duas queries: as transações do mês e as contas fixas do mês, agregadas por categoria.
    As ocorrências do mês precisam existir (`preparar_meses`)."""
    mes = primeiro_dia(mes)
    gastos = GastosDoMes()
    linhas = (
        Transacao.objects.filter(
            usuario=usuario,
            ignorada=False,
            dividida=False,
            data__gte=mes,
            data__lte=ultimo_dia(mes),
        )
        .values("categoria", "tipo", "categoria__tipo")
        .annotate(
            total=Coalesce(Sum("valor_centavos"), 0),
            realizado=Coalesce(Sum("valor_centavos", filter=Q(data__lte=hoje)), 0),
        )
    )
    for linha in linhas:
        sinal = sinal_de_gasto(linha["tipo"], linha["categoria__tipo"])
        if sinal:
            gastos.realizado[linha["categoria"]] += sinal * linha["realizado"]
            gastos.previsto[linha["categoria"]] += sinal * (linha["total"] - linha["realizado"])

    contas = (
        Ocorrencia.objects.filter(
            usuario=usuario, mes_referencia=mes, recorrencia__tipo=Recorrencia.Tipo.CONTA
        )
        .filter(Q(status=Ocorrencia.Status.PREVISTA) | Q(transacao__isnull=True))
        .values("status", categoria_id=F("recorrencia__categoria"))
        .annotate(total=Sum("valor_centavos"))
    )
    futuro = mes >= primeiro_dia(hoje)
    for linha in contas:
        if linha["status"] == Ocorrencia.Status.PAGA:  # "só marcar"
            gastos.realizado[linha["categoria_id"]] += linha["total"]
        elif futuro:
            gastos.previsto[linha["categoria_id"]] += linha["total"]
    return gastos


def filhas_por_pai(categorias: dict) -> dict:
    """{pai: [filhas]} a partir de {pk: {"categoria_pai": ...}}."""
    filhas = defaultdict(list)
    for pk, categoria in categorias.items():
        if categoria["categoria_pai"]:
            filhas[categoria["categoria_pai"]].append(pk)
    return filhas


def progresso(usuario, realizado: dict, previsto: dict, categorias: dict, mes) -> list[dict]:
    """Gasto x limite de cada orçamento do mês (uma query), do mais perto do limite."""
    filhas = filhas_por_pai(categorias)
    itens = []
    for orc in Orcamento.objects.filter(usuario=usuario, mes_referencia=mes).select_related(
        "categoria"
    ):
        ids = [orc.categoria_id, *filhas.get(orc.categoria_id, [])]
        gasto = sum(realizado.get(i, 0) for i in ids)
        falta = sum(previsto.get(i, 0) for i in ids)
        pct = percentual(gasto, orc.limite_centavos)
        itens.append(
            {
                "orcamento": orc.pk,
                "categoria": orc.categoria_id,
                "nome": orc.categoria.nome,
                "gasto_centavos": gasto,
                "previsto_centavos": falta,
                "limite_centavos": orc.limite_centavos,
                "restante_centavos": orc.limite_centavos - gasto,
                "percentual": pct,
                "percentual_com_previsto": percentual(gasto + falta, orc.limite_centavos),
                "pode_estourar": gasto + falta > orc.limite_centavos,
                "faixa": faixa(pct),
            }
        )
    return sorted(
        itens, key=lambda i: (i["percentual"], i["percentual_com_previsto"]), reverse=True
    )


def categorias_do_usuario(usuario) -> dict:
    """{pk: {"pk", "categoria_pai", "nome", "icone", "cor"}} de todas, numa query."""
    return {
        c["pk"]: c
        for c in Categoria.objects.filter(usuario=usuario).values(
            "pk", "categoria_pai", "nome", "icone", "cor"
        )
    }


def progresso_do_mes(usuario, mes: datetime.date, hoje: datetime.date) -> list[dict]:
    """Para a tela de orçamentos: prepara o mês (uma query se já preparado), as categorias,
    os gastos e os orçamentos. Cerca de 5 queries."""
    from .casamento import preparar_meses

    mes = primeiro_dia(mes)
    preparar_meses(usuario, [mes])
    gastos = gastos_do_mes(usuario, mes, hoje)
    return progresso(
        usuario, gastos.realizado, gastos.previsto, categorias_do_usuario(usuario), mes
    )


@transaction.atomic
def repetir_orcamento(orcamento: Orcamento, meses: int = MESES_REPETIDOS) -> int:
    """Copia o limite para os `meses` seguintes que ainda não têm orçamento da categoria.
    Não muda os que já existem. Retorna quantos criou."""
    alvos = [somar_meses(orcamento.mes_referencia, i) for i in range(1, meses + 1)]
    existentes = set(
        Orcamento.objects.filter(
            usuario_id=orcamento.usuario_id,
            categoria_id=orcamento.categoria_id,
            mes_referencia__in=alvos,
        ).values_list("mes_referencia", flat=True)
    )
    novos = [
        Orcamento(
            usuario_id=orcamento.usuario_id,
            categoria_id=orcamento.categoria_id,
            mes_referencia=mes,
            limite_centavos=orcamento.limite_centavos,
        )
        for mes in alvos
        if mes not in existentes
    ]
    Orcamento.objects.bulk_create(novos, ignore_conflicts=True)
    return len(novos)


def alerta_ao_lancar(transacao: Transacao, hoje: datetime.date) -> dict | None:
    """Se este lançamento fez a categoria (ou a pai) passar de 80% ou de 100% do orçamento
    do mês, o aviso para o toast; senão None. Só saídas realizadas (data <= hoje) contam.
    Sem orçamento, uma query; com orçamento, quatro."""
    if (
        transacao.tipo != Transacao.Tipo.SAIDA
        or transacao.categoria_id is None
        or transacao.ignorada
        or transacao.dividida
        or transacao.data > hoje
    ):
        return None
    categoria = transacao.categoria
    mes = primeiro_dia(transacao.data)
    candidatas = [categoria.pk]
    if categoria.categoria_pai_id:
        candidatas.append(categoria.categoria_pai_id)
    orcamentos = list(
        Orcamento.objects.filter(
            usuario_id=transacao.usuario_id, mes_referencia=mes, categoria_id__in=candidatas
        ).select_related("categoria")
    )
    if not orcamentos:
        return None
    filhas = defaultdict(list)
    for pk, pai in Categoria.objects.filter(
        categoria_pai_id__in=[o.categoria_id for o in orcamentos]
    ).values_list("pk", "categoria_pai_id"):
        filhas[pai].append(pk)
    gastos = gastos_do_mes(transacao.usuario_id, mes, hoje)

    melhor = None
    for orc in orcamentos:
        ids = [orc.categoria_id, *filhas.get(orc.categoria_id, [])]
        depois = sum(gastos.realizado.get(i, 0) for i in ids)
        antes = depois - transacao.valor_centavos
        faixa_antes = faixa(percentual(antes, orc.limite_centavos))
        faixa_depois = faixa(percentual(depois, orc.limite_centavos))
        if faixa_depois in (faixa_antes, Faixa.NORMAL):
            continue
        aviso = {
            "categoria": orc.categoria_id,
            "nome": orc.categoria.nome,
            "percentual": percentual(depois, orc.limite_centavos),
            "faixa": faixa_depois,
        }
        if melhor is None or aviso["percentual"] > melhor["percentual"]:
            melhor = aviso
    return melhor
