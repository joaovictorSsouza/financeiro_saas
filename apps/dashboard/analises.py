"""Aba Análises: gastos de um período comparados ao anterior, evolução por categoria, onde
mais gasto e assinaturas detectadas. Só o gasto **realizado**: transações agendadas (data
futura) ficam de fora; ignoradas e divididas seguem a regra do dashboard (as partes de uma
divisão entram no lugar da original), estornos abatem e contas fixas marcadas como pagas sem
transação ("só marcar") contam pelo valor da ocorrência.

Cinco queries, qualquer que seja o período: categorias, transações agregadas por mês e
categoria, "só marcar" por mês e categoria, as saídas (para agrupar por descrição) e as
recorrências (para não sugerir de novo o que já é conta fixa). O resto é Python.
"""

import datetime
import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass

from django.db.models import Exists, F, OuterRef, Q, Sum
from django.db.models.functions import TruncMonth

from apps.financas.datas import primeiro_dia, somar_meses, ultimo_dia, ultimos_meses
from apps.financas.models import Categoria, Ocorrencia, Recorrencia, Transacao
from apps.financas.services.orcamentos import categorias_do_usuario, percentual, sinal_de_gasto
from apps.financas.services.texto import chave_da_descricao

PERIODOS = ("mes", "6meses", "ano")
# Tipografia dos rótulos (o ruff não aceita os caracteres ambíguos no código).
VEZES = "\u00d7"
TRACO = "\u2013"
MESES_EVOLUCAO = 12
MESES_ASSINATURA = 4
MINIMO_MESES_ASSINATURA = 3
TOLERANCIA_ASSINATURA = 0.10
TOP_ONDE_MAIS_GASTO = 8
TOP_MAIORES_GASTOS = 5
TAMANHO_MINIMO_CHAVE = 3

NOMES_MESES = (
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
)


def _curto(mes: datetime.date) -> str:
    return NOMES_MESES[mes.month - 1][:3]


@dataclass(frozen=True)
class Periodo:
    inicio: datetime.date  # dia 1 do primeiro mês
    fim: datetime.date  # dia 1 do último mês
    anterior_inicio: datetime.date
    anterior_fim: datetime.date
    tipo: str

    @classmethod
    def de(cls, tipo: str, ate: datetime.date) -> "Periodo":
        ate = primeiro_dia(ate)
        if tipo == "mes":
            anterior = somar_meses(ate, -1)
            return cls(ate, ate, anterior, anterior, tipo)
        if tipo == "6meses":
            return cls(somar_meses(ate, -5), ate, somar_meses(ate, -11), somar_meses(ate, -6), tipo)
        # Ano: de janeiro até o mês, comparado ao mesmo intervalo do ano anterior.
        janeiro = ate.replace(month=1)
        return cls(
            janeiro, ate, janeiro.replace(year=ate.year - 1), ate.replace(year=ate.year - 1), tipo
        )

    @property
    def meses(self) -> list[datetime.date]:
        return _meses_entre(self.inicio, self.fim)

    @property
    def meses_anteriores(self) -> list[datetime.date]:
        return _meses_entre(self.anterior_inicio, self.anterior_fim)

    def rotulos(self) -> dict:
        """Títulos para a tela e o complemento da frase ("que em outubro")."""
        a, b = self.inicio, self.anterior_inicio
        if self.tipo == "mes":
            anterior = NOMES_MESES[b.month - 1]
            if a.year != b.year:
                anterior = f"{anterior} de {b.year}"
            return {
                "titulo": f"{NOMES_MESES[a.month - 1].capitalize()} {VEZES} {anterior}",
                "atual": _curto(a),
                "anterior": _curto(b),
                "comparacao": f"em {anterior}",
            }
        if self.tipo == "6meses":
            atual = f"{_curto(a)}{TRACO}{_curto(self.fim)}"
            anterior = f"{_curto(b)}{TRACO}{_curto(self.anterior_fim)}"
            return {
                "titulo": f"{atual.capitalize()} {VEZES} {anterior}",
                "atual": atual,
                "anterior": anterior,
                "comparacao": "nos 6 meses anteriores",
            }
        ate = f"jan{TRACO}{_curto(self.fim)}" if self.fim.month > 1 else "jan"
        return {
            "titulo": f"{a.year} {VEZES} {b.year} ({ate})",
            "atual": str(a.year),
            "anterior": str(b.year),
            "comparacao": f"no mesmo período de {b.year}",
        }


def _meses_entre(inicio: datetime.date, fim: datetime.date) -> list[datetime.date]:
    meses, mes = [], inicio
    while mes <= fim:
        meses.append(mes)
        mes = somar_meses(mes, 1)
    return meses


def reais(centavos: int) -> str:
    """123456 → "R$ 1.235" (arredondado para reais, como na frase do design)."""
    inteiro = (abs(centavos) + 50) // 100
    return "R$ " + f"{inteiro:,}".replace(",", ".")


# --- Carga ------------------------------------------------------------------------------


def _gastos_por_mes(usuario, de: datetime.date, ate: datetime.date, hoje: datetime.date):
    """{(mês, categoria_id): gasto realizado} entre os meses `de` e `ate` (inclusive)."""
    gastos = defaultdict(int)
    linhas = (
        Transacao.objects.filter(
            usuario=usuario,
            ignorada=False,
            dividida=False,
            data__gte=de,
            data__lte=min(ultimo_dia(ate), hoje),
        )
        .filter(Q(tipo=Transacao.Tipo.SAIDA) | Q(categoria__tipo=Categoria.Tipo.GASTO))
        .annotate(mes=TruncMonth("data"))
        .values("mes", "categoria", "tipo", "categoria__tipo")
        .annotate(total=Sum("valor_centavos"))
    )
    for linha in linhas:
        sinal = sinal_de_gasto(linha["tipo"], linha["categoria__tipo"])
        gastos[(linha["mes"], linha["categoria"])] += sinal * linha["total"]
    so_marcar = (
        Ocorrencia.objects.filter(
            usuario=usuario,
            status=Ocorrencia.Status.PAGA,
            transacao__isnull=True,
            recorrencia__tipo=Recorrencia.Tipo.CONTA,
            mes_referencia__gte=de,
            mes_referencia__lte=min(ate, primeiro_dia(hoje)),
        )
        .values("mes_referencia", categoria_id=F("recorrencia__categoria"))
        .annotate(total=Sum("valor_centavos"))
    )
    for linha in so_marcar:
        gastos[(linha["mes_referencia"], linha["categoria_id"])] += linha["total"]
    return gastos


def _saidas(usuario, de: datetime.date, ate: datetime.date, hoje: datetime.date) -> list[dict]:
    """As saídas realizadas entre os meses `de` e `ate`, com a marca de "paga uma conta fixa"."""
    quita = Ocorrencia.objects.filter(transacao=OuterRef("pk"))
    return list(
        Transacao.objects.filter(
            usuario=usuario,
            ignorada=False,
            dividida=False,
            tipo=Transacao.Tipo.SAIDA,
            data__gte=de,
            data__lte=min(ultimo_dia(ate), hoje),
        )
        .annotate(conta_fixa=Exists(quita))
        .values("pk", "data", "descricao", "valor_centavos", "categoria", "conta", "conta_fixa")
        .order_by("-valor_centavos", "-data")
    )


# --- Cálculos ---------------------------------------------------------------------------


def _raiz(categorias: dict, categoria_id):
    categoria = categorias.get(categoria_id)
    return (categoria["categoria_pai"] or categoria_id) if categoria else None


def _por_categoria(gastos: dict, categorias: dict, periodo: Periodo, evolucao: list) -> list:
    atual, anterior, serie = defaultdict(int), defaultdict(int), defaultdict(dict)
    meses_atuais, meses_anteriores = set(periodo.meses), set(periodo.meses_anteriores)
    for (mes, categoria_id), total in gastos.items():
        raiz = _raiz(categorias, categoria_id)
        if mes in meses_atuais:
            atual[raiz] += total
        if mes in meses_anteriores:
            anterior[raiz] += total
        serie[raiz][mes] = serie[raiz].get(mes, 0) + total

    itens = []
    for raiz_id in atual.keys() | anterior.keys():
        agora, antes = atual.get(raiz_id, 0), anterior.get(raiz_id, 0)
        if agora == 0 and antes == 0:
            continue
        raiz = categorias.get(raiz_id)
        itens.append(
            {
                "categoria": raiz_id,
                "nome": raiz["nome"] if raiz else "Sem categoria",
                "icone": raiz["icone"] if raiz else "",
                "cor": raiz["cor"] if raiz else "#9E9E9E",
                "total_centavos": agora,
                "anterior_centavos": antes,
                "diferenca_centavos": agora - antes,
                "percentual": percentual(agora - antes, antes),
                "evolucao": [
                    {"mes": mes, "total_centavos": serie[raiz_id].get(mes, 0)} for mes in evolucao
                ],
            }
        )
    return sorted(itens, key=lambda i: (-i["total_centavos"], i["nome"]))


def frase_de_resumo(total: int, anterior: int, categorias: list, rotulos: dict) -> dict:
    """A frase do topo, montada a partir dos números (sem IA). `destaque` é o trecho que a
    tela realça e `sentido` diz se gastou menos, mais ou o mesmo."""
    comparacao = rotulos["comparacao"]
    if total == 0 and anterior == 0:
        return {"texto": "Nenhum gasto registrado neste período.", "destaque": "", "sentido": ""}
    if anterior == 0:
        destaque = reais(total)
        return {
            "texto": f"Você gastou {destaque} neste período. Não há gastos {comparacao} para "
            "comparar.",
            "destaque": destaque,
            "sentido": "",
        }
    diferenca = total - anterior
    if (abs(diferenca) + 50) // 100 == 0:
        return {
            "texto": f"Você gastou o mesmo que {comparacao}.",
            "destaque": "o mesmo",
            "sentido": "igual",
        }
    sentido = "menos" if diferenca < 0 else "mais"
    destaque = f"{reais(diferenca)} a {sentido}"
    texto = f"Você gastou {destaque} que {comparacao}"
    # A categoria que mais puxou nessa direção.
    candidatas = [c for c in categorias if (c["diferenca_centavos"] < 0) == (diferenca < 0)]
    principal = max(candidatas, key=lambda c: abs(c["diferenca_centavos"]), default=None)
    if principal and principal["diferenca_centavos"] != 0:
        texto += f", principalmente em {principal['nome']}"
    return {"texto": f"{texto}.", "destaque": destaque, "sentido": sentido}


def _representante(descricoes: list[str]) -> str:
    """A descrição mais comum do grupo (no empate, a mais recente, que vem primeiro)."""
    return Counter(descricoes).most_common(1)[0][0]


def onde_mais_gasto(saidas: list[dict], periodo: Periodo) -> list[dict]:
    """Saídas do período agrupadas pela descrição normalizada, com total e número de vezes."""
    grupos: dict[str, list[dict]] = defaultdict(list)
    for s in saidas:
        if primeiro_dia(s["data"]) < periodo.inicio:
            continue
        chave = chave_da_descricao(s["descricao"])
        if len(chave) >= TAMANHO_MINIMO_CHAVE:
            grupos[chave].append(s)
    itens = [
        {
            "chave": chave,
            "descricao": _representante([s["descricao"] for s in lista]),
            "total_centavos": sum(s["valor_centavos"] for s in lista),
            "vezes": len(lista),
            "categoria": Counter(s["categoria"] for s in lista).most_common(1)[0][0],
        }
        for chave, lista in grupos.items()
    ]
    itens.sort(key=lambda i: (-i["total_centavos"], i["descricao"]))
    return itens[:TOP_ONDE_MAIS_GASTO]


def maiores_gastos(saidas: list[dict], periodo: Periodo) -> list[dict]:
    no_periodo = [s for s in saidas if primeiro_dia(s["data"]) >= periodo.inicio]
    return [
        {
            "transacao": s["pk"],
            "data": s["data"],
            "descricao": s["descricao"],
            "valor_centavos": s["valor_centavos"],
            "categoria": s["categoria"],
            "conta": s["conta"],
        }
        for s in no_periodo[:TOP_MAIORES_GASTOS]  # já vêm do maior para o menor
    ]


def assinaturas(saidas: list[dict], ate: datetime.date, recorrencias: list[dict]) -> list[dict]:
    """Gastos que se repetem: mesma descrição normalizada com valor parecido (±10% da
    mediana) em pelo menos 3 dos últimos 4 meses (até `ate`). Fica de fora o que já é conta
    fixa: pagamentos vinculados a uma ocorrência ou com o mesmo nome de uma recorrência."""
    meses = set(ultimos_meses(ate, MESES_ASSINATURA))
    ja_fixas = {chave_da_descricao(r["nome"]) for r in recorrencias}
    grupos: dict[str, list[dict]] = defaultdict(list)
    for s in saidas:
        if primeiro_dia(s["data"]) not in meses:
            continue
        chave = chave_da_descricao(s["descricao"])
        if len(chave) >= TAMANHO_MINIMO_CHAVE:
            grupos[chave].append(s)

    itens = []
    for chave, lista in grupos.items():
        if chave in ja_fixas or any(s["conta_fixa"] for s in lista):
            continue
        por_mes = defaultdict(int)
        for s in lista:
            por_mes[primeiro_dia(s["data"])] += s["valor_centavos"]
        if len(por_mes) < MINIMO_MESES_ASSINATURA:
            continue
        mediana = int(statistics.median(por_mes.values()))
        parecidos = [
            v for v in por_mes.values() if abs(v - mediana) <= mediana * TOLERANCIA_ASSINATURA
        ]
        if len(parecidos) < MINIMO_MESES_ASSINATURA:
            continue
        itens.append(
            {
                "chave": chave,
                "nome": _representante([s["descricao"] for s in lista]),
                "valor_mensal_centavos": mediana,
                "meses": len(parecidos),
                "dia_do_mes": Counter(s["data"].day for s in lista).most_common(1)[0][0],
                "categoria": Counter(s["categoria"] for s in lista).most_common(1)[0][0],
                "conta": Counter(s["conta"] for s in lista).most_common(1)[0][0],
            }
        )
    itens.sort(key=lambda i: (-i["valor_mensal_centavos"], i["nome"]))
    return itens


def analises(usuario, periodo_tipo: str, ate: datetime.date, hoje: datetime.date) -> dict:
    periodo = Periodo.de(periodo_tipo, ate)
    evolucao = ultimos_meses(periodo.fim, MESES_EVOLUCAO)
    inicio_carga = min(periodo.anterior_inicio, evolucao[0])
    inicio_saidas = min(periodo.inicio, somar_meses(periodo.fim, -(MESES_ASSINATURA - 1)))

    categorias = categorias_do_usuario(usuario)
    gastos = _gastos_por_mes(usuario, inicio_carga, periodo.fim, hoje)
    saidas = _saidas(usuario, inicio_saidas, periodo.fim, hoje)
    recorrencias = list(
        Recorrencia.objects.filter(usuario=usuario, ativa=True, tipo=Recorrencia.Tipo.CONTA).values(
            "nome"
        )
    )

    por_categoria = _por_categoria(gastos, categorias, periodo, evolucao)
    total = sum(c["total_centavos"] for c in por_categoria)
    anterior = sum(c["anterior_centavos"] for c in por_categoria)
    rotulos = periodo.rotulos()
    detectadas = assinaturas(saidas, periodo.fim, recorrencias)
    return {
        "periodo": periodo.tipo,
        "inicio": periodo.inicio,
        "fim": ultimo_dia(periodo.fim),
        "anterior_inicio": periodo.anterior_inicio,
        "anterior_fim": ultimo_dia(periodo.anterior_fim),
        "rotulos": {k: rotulos[k] for k in ("titulo", "atual", "anterior")},
        "resumo": frase_de_resumo(total, anterior, por_categoria, rotulos),
        "total_centavos": total,
        "anterior_centavos": anterior,
        "diferenca_centavos": total - anterior,
        "percentual": percentual(total - anterior, anterior),
        "categorias": por_categoria,
        "onde_mais_gasto": onde_mais_gasto(saidas, periodo),
        "maiores_gastos": maiores_gastos(saidas, periodo),
        "assinaturas": detectadas,
        "assinaturas_total_centavos": sum(a["valor_mensal_centavos"] for a in detectadas),
    }
