"""Cálculos do dashboard (só leitura agregada; o app não tem models).

Convenções:
- Entram nas somas só transações não ignoradas e não divididas (as partes de uma
  divisão entram no lugar da original).
- Receita = entrada sem categoria ou com categoria de receita.
- Estorno = entrada com categoria de gasto: abate o gasto da categoria e as despesas.
- Despesas = saídas - estornos.
"""

import datetime
from collections import defaultdict

from django.db.models import Q, Sum
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from apps.bancos.models import ConexaoPluggy
from apps.bancos.services.segredo import alertas_do_segredo
from apps.financas.datas import primeiro_dia, somar_meses, ultimo_dia, ultimos_meses
from apps.financas.models import (
    Categoria,
    ContaFinanceira,
    Orcamento,
    Recorrencia,
    Transacao,
)
from apps.financas.services.casamento import preparar_meses
from apps.financas.services.texto import normalizar

from .projecao import Planejamento, janela_para

DIAS_PROXIMAS_CONTAS = 7
DIAS_AVISO_CONSENTIMENTO = 15
STATUS_COM_PROBLEMA = {"LOGIN_ERROR", "OUTDATED", "WAITING_USER_INPUT", "NAO_ENCONTRADO"}
TOP_MAIORES_GASTOS = 5
PALAVRAS_FATURA = ("fatura", "cartao")

Q_RECEITA = Q(tipo=Transacao.Tipo.ENTRADA) & (
    Q(categoria__isnull=True) | Q(categoria__tipo=Categoria.Tipo.RECEITA)
)
Q_ESTORNO = Q(tipo=Transacao.Tipo.ENTRADA, categoria__tipo=Categoria.Tipo.GASTO)
Q_SAIDA = Q(tipo=Transacao.Tipo.SAIDA)


def _soma(campo="valor_centavos", **filtro):
    return Coalesce(Sum(campo, **filtro), 0)


def transacoes_contabeis(usuario):
    return Transacao.objects.filter(usuario=usuario, ignorada=False, dividida=False)


def transacoes_do_mes(usuario, mes: datetime.date):
    return transacoes_contabeis(usuario).filter(data__gte=mes, data__lte=ultimo_dia(mes))


def totais(queryset) -> dict:
    t = queryset.aggregate(
        receitas=_soma(filter=Q_RECEITA),
        saidas=_soma(filter=Q_SAIDA),
        estornos=_soma(filter=Q_ESTORNO),
    )
    return {"receitas": t["receitas"], "despesas": t["saidas"] - t["estornos"]}


def _totais_do_mes_e_anterior(usuario, mes: datetime.date) -> tuple[dict, dict, int]:
    """Receitas e despesas do mês e do anterior e a fatura do cartão no mês, numa query."""
    anterior = somar_meses(mes, -1)
    no_mes = Q(data__gte=mes, data__lte=ultimo_dia(mes))
    no_anterior = Q(data__gte=anterior, data__lte=ultimo_dia(anterior))
    t = (
        transacoes_contabeis(usuario)
        .filter(data__gte=anterior, data__lte=ultimo_dia(mes))
        .aggregate(
            receitas=_soma(filter=no_mes & Q_RECEITA),
            saidas=_soma(filter=no_mes & Q_SAIDA),
            estornos=_soma(filter=no_mes & Q_ESTORNO),
            receitas_ant=_soma(filter=no_anterior & Q_RECEITA),
            saidas_ant=_soma(filter=no_anterior & Q_SAIDA),
            estornos_ant=_soma(filter=no_anterior & Q_ESTORNO),
            fatura=_soma(
                filter=no_mes & Q_SAIDA & Q(conta__tipo=ContaFinanceira.Tipo.CARTAO_CREDITO)
            ),
        )
    )
    atual = {"receitas": t["receitas"], "despesas": t["saidas"] - t["estornos"]}
    ant = {"receitas": t["receitas_ant"], "despesas": t["saidas_ant"] - t["estornos_ant"]}
    return atual, ant, t["fatura"]


def percentual(parte: int, total: int) -> float | None:
    return round(parte * 100 / total, 1) if total else None


def _comparacao(atual: int, anterior: int) -> dict:
    diferenca = atual - anterior
    return {
        "anterior": anterior,
        "diferenca": diferenca,
        "percentual": percentual(diferenca, anterior),
    }


def _gasto_liquido_por_categoria(queryset) -> dict:
    """{categoria_id ou None: saídas - estornos}, por categoria exata."""
    linhas = (
        queryset.filter(Q_SAIDA | Q_ESTORNO)
        .values("categoria", "tipo")
        .annotate(total=Sum("valor_centavos"))
    )
    gastos = defaultdict(int)
    for linha in linhas:
        sinal = 1 if linha["tipo"] == Transacao.Tipo.SAIDA else -1
        gastos[linha["categoria"]] += sinal * linha["total"]
    return gastos


def _categorias(usuario) -> dict:
    """{pk: {"pai": pk|None, "nome", "icone", "cor"}} de todas as categorias, numa query."""
    return {
        c["pk"]: c
        for c in Categoria.objects.filter(usuario=usuario).values(
            "pk", "categoria_pai", "nome", "icone", "cor"
        )
    }


def gastos_por_categoria(gastos: dict, categorias: dict, despesas: int) -> list[dict]:
    """Agrupado pela categoria pai (subcategorias somam na pai)."""
    por_raiz = defaultdict(int)
    for categoria_id, total in gastos.items():
        categoria = categorias.get(categoria_id)
        raiz = (categoria["categoria_pai"] or categoria_id) if categoria else None
        por_raiz[raiz] += total

    itens = []
    for raiz_id, total in por_raiz.items():
        if total == 0:
            continue
        raiz = categorias.get(raiz_id)
        itens.append(
            {
                "categoria": raiz_id,
                "nome": raiz["nome"] if raiz else "Sem categoria",
                "icone": raiz["icone"] if raiz else "",
                "cor": raiz["cor"] if raiz else "#9E9E9E",
                "total_centavos": total,
                "percentual": percentual(total, despesas),
            }
        )
    return sorted(itens, key=lambda i: i["total_centavos"], reverse=True)


def orcamentos(usuario, gastos: dict, categorias: dict, mes) -> list[dict]:
    """Gasto x limite. Orçamento de categoria pai inclui as subcategorias."""
    filhas = defaultdict(list)
    for pk, categoria in categorias.items():
        if categoria["categoria_pai"]:
            filhas[categoria["categoria_pai"]].append(pk)

    itens = []
    for orc in Orcamento.objects.filter(usuario=usuario, mes_referencia=mes).select_related(
        "categoria"
    ):
        ids = [orc.categoria_id, *filhas.get(orc.categoria_id, [])]
        gasto = sum(gastos.get(i, 0) for i in ids)
        itens.append(
            {
                "orcamento": orc.pk,
                "categoria": orc.categoria_id,
                "nome": orc.categoria.nome,
                "gasto_centavos": gasto,
                "limite_centavos": orc.limite_centavos,
                "restante_centavos": orc.limite_centavos - gasto,
                "percentual": percentual(gasto, orc.limite_centavos),
            }
        )
    return sorted(itens, key=lambda i: i["percentual"], reverse=True)


def _limite_proximas_contas(hoje: datetime.date) -> datetime.date:
    return hoje + datetime.timedelta(days=DIAS_PROXIMAS_CONTAS)


def proximas_contas(usuario, hoje: datetime.date, planejamento=None) -> list[dict]:
    """Contas previstas dos próximos 7 dias (independe do mês consultado). Com o
    `planejamento` já carregado, não faz query."""
    limite = _limite_proximas_contas(hoje)
    if planejamento is None:
        preparar_meses(usuario, [hoje, limite])
        planejamento = Planejamento(usuario, hoje, hoje, limite)
    return [
        {
            "ocorrencia": o["pk"],
            "nome": o["nome"],
            "vencimento": o["vencimento"],
            "valor_centavos": o["valor_centavos"],
            "categoria": o["categoria"],
        }
        for o in planejamento.ocorrencias
        if o["tipo"] == Recorrencia.Tipo.CONTA and hoje <= o["vencimento"] <= limite
    ]


def maiores_gastos(queryset) -> list[dict]:
    return [
        {
            "transacao": t.pk,
            "data": t.data,
            "descricao": t.descricao,
            "valor_centavos": t.valor_centavos,
            "categoria": t.categoria_id,
            "categoria_nome": t.categoria.nome if t.categoria else None,
            "conta": t.conta_id,
        }
        for t in queryset.filter(Q_SAIDA)
        .select_related("categoria")
        .order_by("-valor_centavos", "-data")[:TOP_MAIORES_GASTOS]
    ]


def conexoes_bancarias(usuario) -> list[dict]:
    return [
        {
            "conexao": c.pk,
            "instituicao": c.instituicao,
            "status": c.status,
            "ultima_sincronizacao": c.ultima_sincronizacao,
            "consentimento_expira_em": c.consentimento_expira_em,
        }
        for c in ConexaoPluggy.objects.filter(usuario=usuario, ativa=True).order_by("instituicao")
    ]


def ultima_sincronizacao(conexoes: list[dict]):
    """A mais antiga entre as conexões ativas (None se não há conexão ou se alguma nunca
    sincronizou): o frontend decide se pede uma sincronização manual."""
    datas = [c["ultima_sincronizacao"] for c in conexoes]
    if not datas or None in datas:
        return None
    return min(datas)


def _alertas_das_conexoes(usuario, conexoes: list[dict], hoje: datetime.date) -> list[dict]:
    itens = []
    limite = hoje + datetime.timedelta(days=DIAS_AVISO_CONSENTIMENTO)
    for c in conexoes:
        nome = c["instituicao"] or "banco"
        if c["status"] in STATUS_COM_PROBLEMA:
            itens.append(
                {
                    "tipo": "conexao_com_problema",
                    "mensagem": f"A conexão com {nome} precisa de atenção ({c['status']}). "
                    "Reconecte o banco no Meu Pluggy.",
                    "transacao": None,
                }
            )
        expira = c["consentimento_expira_em"]
        if expira and timezone.localdate(expira) <= limite:
            itens.append(
                {
                    "tipo": "consentimento_vencendo",
                    "mensagem": f"O consentimento do Open Finance com {nome} vence em "
                    f"{timezone.localdate(expira):%d/%m/%Y}. Renove no Meu Pluggy.",
                    "transacao": None,
                }
            )
    return itens


def alertas(usuario, mes, hoje: datetime.date | None = None, conexoes=None) -> list[dict]:
    """- Possível pagamento de fatura na corrente sem `ignorada` (contaria a despesa duas
      vezes). Com a Pluggy, a sincronização já ignora sozinha quando a categoria do banco
      indica pagamento de fatura, então isto vira exceção (contas manuais, categoria nula).
    - Conexões com problema ou consentimento perto de vencer.
    - Só para superusuários: client_secret da Pluggy vencendo ou vencido."""
    suspeitas = Transacao.objects.filter(
        usuario=usuario,
        conta__tipo=ContaFinanceira.Tipo.CORRENTE,
        tipo=Transacao.Tipo.SAIDA,
        ignorada=False,
        transacao_pai__isnull=True,
        data__gte=mes,
        data__lte=ultimo_dia(mes),
    ).order_by("data")
    itens = []
    for t in suspeitas:
        texto = normalizar(f"{t.descricao} {t.descricao_original}")
        if any(palavra in texto for palavra in PALAVRAS_FATURA):
            itens.append(
                {
                    "tipo": "fatura_nao_ignorada",
                    "mensagem": (
                        f"“{t.descricao}” parece o pagamento da fatura do cartão. "
                        "Marque como ignorada para não contar a despesa duas vezes."
                    ),
                    "transacao": t.pk,
                }
            )
    hoje = hoje or timezone.localdate()
    if conexoes is None:
        conexoes = conexoes_bancarias(usuario)
    itens += _alertas_das_conexoes(usuario, conexoes, hoje)
    if getattr(usuario, "is_superuser", False):
        itens += alertas_do_segredo(hoje)
    return itens


def meses_ate(hoje: datetime.date, ate: datetime.date) -> list[datetime.date]:
    """Do mês atual até o mês de `ate`."""
    mes, fim, meses = primeiro_dia(hoje), primeiro_dia(ate), []
    while mes <= fim:
        meses.append(mes)
        mes = somar_meses(mes, 1)
    return meses


def fim_do_mes(usuario, mes: datetime.date, hoje: datetime.date | None = None) -> dict:
    """O que entrou no cálculo do fim do mês (a lista que abre ao tocar no card)."""
    hoje = hoje or timezone.localdate()
    mes = primeiro_dia(mes)
    de, ate = janela_para(mes, hoje, meses_seguintes=0)
    preparar_meses(usuario, [mes, *meses_ate(hoje, ate)])
    planejamento = Planejamento(usuario, hoje, de, ate)
    fim = ultimo_dia(mes)
    agendadas = []
    if mes >= primeiro_dia(hoje):
        agendadas = list(
            Transacao.objects.filter(
                usuario=usuario,
                transacao_pai__isnull=True,
                conta__ativa=True,
                data__gt=hoje,
                data__gte=mes,
                data__lte=fim,
            )
            .exclude(conta__tipo=ContaFinanceira.Tipo.CARTAO_CREDITO)
            .values(
                "pk",
                "data",
                "descricao",
                "valor_centavos",
                "tipo",
                "conta",
                "ignorada",
                "transferencia",
            )
            .order_by("data", "criado_em")
        )
    return {
        "detalhamento": planejamento.detalhamento(mes),
        "agendadas": [
            {**t, "transacao": t.pop("pk"), "transferencia": t["transferencia"] is not None}
            for t in agendadas
        ],
        "ocorrencias": [
            {
                "ocorrencia": o["pk"],
                "nome": o["nome"],
                "tipo": o["tipo"],
                "mes_referencia": o["mes_referencia"],
                "vencimento": o["vencimento"],
                "valor_centavos": o["valor_centavos"],
                "atrasada_de_mes_anterior": o["atrasada_de_mes_anterior"],
            }
            for o in planejamento.ocorrencias_do_detalhamento(mes)
        ],
        "faturas": [vars(f) for f in planejamento.faturas_entre(max(mes, hoje), fim)]
        if mes >= primeiro_dia(hoje)
        else [],
    }


def resumo(usuario, mes: datetime.date, hoje: datetime.date | None = None) -> dict:
    """Cada parte é uma query agregada (cerca de 12 no total, mais a autenticação): com o
    banco longe, o que pesa é o número de idas e voltas, não o tamanho do resultado."""
    hoje = hoje or timezone.localdate()
    mes = primeiro_dia(mes)
    de, ate = janela_para(mes, hoje)
    # Numa query só: o mês consultado, a janela de próximas contas e os meses da projeção
    # (do atual até o último da faixa), para as ocorrências deles existirem.
    preparar_meses(usuario, [mes, hoje, _limite_proximas_contas(hoje), *meses_ate(hoje, ate)])

    do_mes = transacoes_do_mes(usuario, mes)
    conexoes = conexoes_bancarias(usuario)
    atual, anterior, fatura_cartao = _totais_do_mes_e_anterior(usuario, mes)
    planejamento = Planejamento(usuario, hoje, de, ate)
    detalhe = planejamento.detalhamento(mes)
    do_mes_pendentes = [o for o in planejamento.ocorrencias if o["mes_referencia"] == mes]
    contas_a_pagar = sum(
        o["valor_centavos"] for o in do_mes_pendentes if o["tipo"] == Recorrencia.Tipo.CONTA
    )
    receitas_a_receber = sum(
        o["valor_centavos"] for o in do_mes_pendentes if o["tipo"] == Recorrencia.Tipo.RECEITA
    )
    gastos = _gasto_liquido_por_categoria(do_mes)
    categorias = _categorias(usuario)

    return {
        "mes": mes,
        "saldo_atual": planejamento.saldo_hoje,
        "receitas_mes": atual["receitas"],
        "despesas_mes": atual["despesas"],
        "comparacao_mes_anterior": {
            "receitas": _comparacao(atual["receitas"], anterior["receitas"]),
            "despesas": _comparacao(atual["despesas"], anterior["despesas"]),
        },
        "contas_a_pagar": contas_a_pagar,
        "receitas_a_receber": receitas_a_receber,
        "fatura_cartao": fatura_cartao,
        "saldo_previsto_fim_mes": detalhe["saldo_fim"],
        "fim_do_mes": detalhe,
        "proximos_meses": planejamento.proximos_meses(mes),
        "gastos_por_categoria": gastos_por_categoria(gastos, categorias, atual["despesas"]),
        "proximas_contas": proximas_contas(usuario, hoje, planejamento),
        "orcamentos": orcamentos(usuario, gastos, categorias, mes),
        "maiores_gastos": maiores_gastos(do_mes),
        "alertas": alertas(usuario, mes, hoje, conexoes),
        "ultima_sincronizacao": ultima_sincronizacao(conexoes),
        "conexoes_bancarias": conexoes,
    }


def evolucao(usuario, ate: datetime.date, meses: int) -> list[dict]:
    lista = ultimos_meses(ate, meses)
    linhas = (
        transacoes_contabeis(usuario)
        .filter(data__gte=lista[0], data__lte=ultimo_dia(lista[-1]))
        .annotate(mes=TruncMonth("data"))
        .values("mes")
        .annotate(
            receitas=_soma(filter=Q_RECEITA),
            saidas=_soma(filter=Q_SAIDA),
            estornos=_soma(filter=Q_ESTORNO),
        )
    )
    por_mes = {linha["mes"]: linha for linha in linhas}
    resultado = []
    for mes in lista:
        linha = por_mes.get(mes, {"receitas": 0, "saidas": 0, "estornos": 0})
        despesas = linha["saidas"] - linha["estornos"]
        resultado.append(
            {
                "mes": mes,
                "receitas": linha["receitas"],
                "despesas": despesas,
                "resultado": linha["receitas"] - despesas,
            }
        )
    return resultado
