"""Cálculos do dashboard (só leitura agregada; o app não tem models).

Convenções:
- Entram nas somas só transações não ignoradas e não divididas (as partes de uma
  divisão entram no lugar da original).
- Receita = entrada sem categoria ou com categoria de receita.
- Estorno = entrada com categoria de gasto: abate o gasto da categoria e as despesas.
- Despesas = saídas - estornos.
- Gasto realizado x previsto: ver `MovimentoDoMes`.
"""

import datetime
from collections import defaultdict
from dataclasses import dataclass, field

from django.db.models import F, Q, Sum
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from apps.bancos.models import ConexaoPluggy
from apps.bancos.services.segredo import alertas_do_segredo
from apps.financas.datas import primeiro_dia, somar_meses, ultimo_dia, ultimos_meses
from apps.financas.models import (
    Categoria,
    ContaFinanceira,
    Ocorrencia,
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


@dataclass
class MovimentoDoMes:
    """O que o resumo precisa das transações do mês e do anterior.

    Gasto realizado = saídas com data <= hoje - estornos, mais as contas fixas marcadas como
    pagas sem transação vinculada ("só marcar"), pelo valor da ocorrência. Gasto previsto =
    agendadas do mês (data > hoje) + contas fixas não pagas do mês (só no mês atual ou
    futuro). Uma ocorrência quitada por uma transação conta só pela transação.
    """

    receitas: int = 0
    receitas_anterior: int = 0
    despesas_anterior: int = 0
    fatura_cartao: int = 0
    realizado: dict = field(default_factory=lambda: defaultdict(int))
    previsto: dict = field(default_factory=lambda: defaultdict(int))

    @property
    def despesas(self) -> int:
        return sum(self.realizado.values())

    @property
    def despesas_previstas(self) -> int:
        return sum(self.previsto.values())


def _sinal_de_gasto(tipo: str, tipo_categoria: str | None) -> int:
    """+1 para saída, -1 para estorno (entrada com categoria de gasto), 0 para receita."""
    if tipo == Transacao.Tipo.SAIDA:
        return 1
    return -1 if tipo_categoria == Categoria.Tipo.GASTO else 0


def movimento_do_mes(
    usuario, mes: datetime.date, hoje: datetime.date, planejamento=None
) -> MovimentoDoMes:
    """Duas queries: as transações do mês e do anterior agregadas por categoria e as contas
    fixas pagas sem transação. As previstas vêm do `planejamento` (já carregado)."""
    anterior = somar_meses(mes, -1)
    fim = ultimo_dia(mes)
    no_mes = Q(data__gte=mes, data__lte=fim)
    no_anterior = Q(data__gte=anterior, data__lt=mes)
    ate_hoje = Q(data__lte=hoje)
    linhas = (
        transacoes_contabeis(usuario)
        .filter(data__gte=anterior, data__lte=fim)
        .values("categoria", "tipo", "categoria__tipo")
        .annotate(
            mes_total=_soma(filter=no_mes),
            mes_realizado=_soma(filter=no_mes & ate_hoje),
            anterior_total=_soma(filter=no_anterior),
            anterior_realizado=_soma(filter=no_anterior & ate_hoje),
            fatura=_soma(
                filter=no_mes & Q_SAIDA & Q(conta__tipo=ContaFinanceira.Tipo.CARTAO_CREDITO)
            ),
        )
    )
    m = MovimentoDoMes()
    for linha in linhas:
        m.fatura_cartao += linha["fatura"]
        sinal = _sinal_de_gasto(linha["tipo"], linha["categoria__tipo"])
        if sinal == 0:
            m.receitas += linha["mes_total"]
            m.receitas_anterior += linha["anterior_total"]
            continue
        categoria = linha["categoria"]
        m.realizado[categoria] += sinal * linha["mes_realizado"]
        m.previsto[categoria] += sinal * (linha["mes_total"] - linha["mes_realizado"])
        m.despesas_anterior += sinal * linha["anterior_realizado"]

    pagas_sem_transacao = (
        Ocorrencia.objects.filter(
            usuario=usuario,
            status=Ocorrencia.Status.PAGA,
            transacao__isnull=True,
            recorrencia__tipo=Recorrencia.Tipo.CONTA,
            mes_referencia__in=(anterior, mes),
        )
        .values("mes_referencia", categoria_id=F("recorrencia__categoria"))
        .annotate(total=Sum("valor_centavos"))
    )
    for linha in pagas_sem_transacao:
        if linha["mes_referencia"] == mes:
            m.realizado[linha["categoria_id"]] += linha["total"]
        else:
            m.despesas_anterior += linha["total"]

    # Mês passado: só o realizado (o que não foi pago não vai mais sair naquele mês).
    if planejamento is not None and mes >= primeiro_dia(hoje):
        for o in planejamento.ocorrencias:
            if o["mes_referencia"] == mes and o["tipo"] == Recorrencia.Tipo.CONTA:
                m.previsto[o["categoria"]] += o["valor_centavos"]
    return m


def percentual(parte: int, total: int) -> float | None:
    return round(parte * 100 / total, 1) if total else None


def _comparacao(atual: int, anterior: int) -> dict:
    diferenca = atual - anterior
    return {
        "anterior": anterior,
        "diferenca": diferenca,
        "percentual": percentual(diferenca, anterior),
    }


def _categorias(usuario) -> dict:
    """{pk: {"pai": pk|None, "nome", "icone", "cor"}} de todas as categorias, numa query."""
    return {
        c["pk"]: c
        for c in Categoria.objects.filter(usuario=usuario).values(
            "pk", "categoria_pai", "nome", "icone", "cor"
        )
    }


def _por_raiz(gastos: dict, categorias: dict) -> dict:
    """Soma as subcategorias na categoria pai."""
    por_raiz = defaultdict(int)
    for categoria_id, total in gastos.items():
        categoria = categorias.get(categoria_id)
        raiz = (categoria["categoria_pai"] or categoria_id) if categoria else None
        por_raiz[raiz] += total
    return por_raiz


def gastos_por_categoria(realizado: dict, previsto: dict, categorias: dict) -> list[dict]:
    """Agrupado pela categoria pai (subcategorias somam na pai). `total` = realizado +
    previsto, e o percentual é sobre a soma dos totais."""
    realizado_raiz = _por_raiz(realizado, categorias)
    previsto_raiz = _por_raiz(previsto, categorias)
    itens = []
    for raiz_id in realizado_raiz.keys() | previsto_raiz.keys():
        feito, falta = realizado_raiz.get(raiz_id, 0), previsto_raiz.get(raiz_id, 0)
        if feito == 0 and falta == 0:
            continue
        raiz = categorias.get(raiz_id)
        itens.append(
            {
                "categoria": raiz_id,
                "nome": raiz["nome"] if raiz else "Sem categoria",
                "icone": raiz["icone"] if raiz else "",
                "cor": raiz["cor"] if raiz else "#9E9E9E",
                "realizado_centavos": feito,
                "previsto_centavos": falta,
                "total_centavos": feito + falta,
            }
        )
    soma = sum(i["total_centavos"] for i in itens)
    for item in itens:
        item["percentual"] = percentual(item["total_centavos"], soma)
    return sorted(itens, key=lambda i: (-i["total_centavos"], i["nome"]))


def orcamentos(usuario, realizado: dict, previsto: dict, categorias: dict, mes) -> list[dict]:
    """Gasto x limite. Orçamento de categoria pai inclui as subcategorias. As faixas usam o
    realizado; `pode_estourar` diz se realizado + previsto passa do limite."""
    filhas = defaultdict(list)
    for pk, categoria in categorias.items():
        if categoria["categoria_pai"]:
            filhas[categoria["categoria_pai"]].append(pk)

    itens = []
    for orc in Orcamento.objects.filter(usuario=usuario, mes_referencia=mes).select_related(
        "categoria"
    ):
        ids = [orc.categoria_id, *filhas.get(orc.categoria_id, [])]
        gasto = sum(realizado.get(i, 0) for i in ids)
        falta = sum(previsto.get(i, 0) for i in ids)
        itens.append(
            {
                "orcamento": orc.pk,
                "categoria": orc.categoria_id,
                "nome": orc.categoria.nome,
                "gasto_centavos": gasto,
                "previsto_centavos": falta,
                "limite_centavos": orc.limite_centavos,
                "restante_centavos": orc.limite_centavos - gasto,
                "percentual": percentual(gasto, orc.limite_centavos),
                "percentual_com_previsto": percentual(gasto + falta, orc.limite_centavos),
                "pode_estourar": gasto + falta > orc.limite_centavos,
            }
        )
    return sorted(
        itens, key=lambda i: (i["percentual"], i["percentual_com_previsto"]), reverse=True
    )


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
    planejamento = Planejamento(usuario, hoje, de, ate)
    movimento = movimento_do_mes(usuario, mes, hoje, planejamento)
    detalhe = planejamento.detalhamento(mes)
    do_mes_pendentes = [o for o in planejamento.ocorrencias if o["mes_referencia"] == mes]
    contas_a_pagar = sum(
        o["valor_centavos"] for o in do_mes_pendentes if o["tipo"] == Recorrencia.Tipo.CONTA
    )
    receitas_a_receber = sum(
        o["valor_centavos"] for o in do_mes_pendentes if o["tipo"] == Recorrencia.Tipo.RECEITA
    )
    categorias = _categorias(usuario)

    return {
        "mes": mes,
        "saldo_atual": planejamento.saldo_hoje,
        "receitas_mes": movimento.receitas,
        "despesas_mes": movimento.despesas,
        "despesas_previstas": movimento.despesas_previstas,
        "comparacao_mes_anterior": {
            "receitas": _comparacao(movimento.receitas, movimento.receitas_anterior),
            "despesas": _comparacao(movimento.despesas, movimento.despesas_anterior),
        },
        "contas_a_pagar": contas_a_pagar,
        "receitas_a_receber": receitas_a_receber,
        "fatura_cartao": movimento.fatura_cartao,
        "saldo_previsto_fim_mes": detalhe["saldo_fim"],
        "fim_do_mes": detalhe,
        "proximos_meses": planejamento.proximos_meses(mes),
        "gastos_por_categoria": gastos_por_categoria(
            movimento.realizado, movimento.previsto, categorias
        ),
        "proximas_contas": proximas_contas(usuario, hoje, planejamento),
        "orcamentos": orcamentos(usuario, movimento.realizado, movimento.previsto, categorias, mes),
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
