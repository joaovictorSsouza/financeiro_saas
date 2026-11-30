# ruff: noqa: RUF001  (os rótulos usam o sinal de vezes e o traço tipográficos, como na tela)
import datetime

import pytest

from apps.dashboard.analises import Periodo, analises, frase_de_resumo, reais
from apps.financas.tests.factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    RecorrenciaFactory,
    TransacaoFactory,
)

pytestmark = pytest.mark.django_db
d = datetime.date
NOV = d(2026, 11, 1)
HOJE = d(2026, 11, 20)
URL = "/api/v1/dashboard/analises/"


@pytest.fixture
def c(usuario):
    """Conta, Alimentação > Mercado, Lazer, Transporte e Salário."""
    obj = type("Cenario", (), {})()
    obj.conta = ContaFinanceiraFactory(usuario=usuario)
    obj.alimentacao = CategoriaFactory(usuario=usuario, nome="Alimentação")
    obj.mercado = CategoriaFactory(usuario=usuario, nome="Mercado", categoria_pai=obj.alimentacao)
    obj.lazer = CategoriaFactory(usuario=usuario, nome="Lazer")
    obj.transporte = CategoriaFactory(usuario=usuario, nome="Transporte")
    obj.salario = CategoriaFactory(usuario=usuario, nome="Salário", tipo="receita")
    return obj


def t(usuario, c, valor, data, categoria=None, tipo="saida", descricao="Compra", **extra):
    return TransacaoFactory(
        usuario=usuario,
        conta=c.conta,
        valor_centavos=valor,
        data=data,
        tipo=tipo,
        categoria=categoria,
        descricao=descricao,
        **extra,
    )


def _categorias(r):
    return {
        i["nome"]: (i["total_centavos"], i["anterior_centavos"], i["percentual"])
        for i in r["categorias"]
    }


# --- Períodos e rótulos -----------------------------------------------------------------


def test_periodos():
    mes = Periodo.de("mes", d(2026, 11, 15))
    assert (mes.inicio, mes.fim, mes.anterior_inicio, mes.anterior_fim) == (
        NOV,
        NOV,
        d(2026, 10, 1),
        d(2026, 10, 1),
    )
    seis = Periodo.de("6meses", NOV)
    assert (seis.inicio, seis.anterior_inicio, seis.anterior_fim) == (
        d(2026, 6, 1),
        d(2025, 12, 1),
        d(2026, 5, 1),
    )
    ano = Periodo.de("ano", NOV)
    assert (ano.inicio, ano.fim, ano.anterior_inicio, ano.anterior_fim) == (
        d(2026, 1, 1),
        NOV,
        d(2025, 1, 1),
        d(2025, 11, 1),
    )


def test_rotulos():
    assert Periodo.de("mes", NOV).rotulos()["titulo"] == "Novembro × outubro"
    janeiro = Periodo.de("mes", d(2027, 1, 1)).rotulos()
    assert janeiro["titulo"] == "Janeiro × dezembro de 2026"
    assert janeiro["comparacao"] == "em dezembro de 2026"
    seis = Periodo.de("6meses", NOV).rotulos()
    assert (seis["titulo"], seis["atual"], seis["anterior"]) == (
        "Jun–nov × dez–mai",
        "jun–nov",
        "dez–mai",
    )
    ano = Periodo.de("ano", NOV).rotulos()
    assert (ano["titulo"], ano["comparacao"]) == (
        "2026 × 2025 (jan–nov)",
        "no mesmo período de 2025",
    )
    assert Periodo.de("ano", d(2026, 1, 1)).rotulos()["titulo"] == "2026 × 2025 (jan)"


def test_reais_arredonda_para_reais():
    assert reais(53_549) == "R$ 535"
    assert reais(-53_550) == "R$ 536"
    assert reais(123_456_789) == "R$ 1.234.568"


# --- Frase de resumo --------------------------------------------------------------------


ROTULOS = {"comparacao": "em outubro"}


def _cat(nome, diferenca):
    return {"nome": nome, "diferenca_centavos": diferenca}


@pytest.mark.parametrize(
    ("total", "anterior", "categorias", "texto", "sentido"),
    [
        (
            100_000,
            153_500,
            [_cat("Lazer", 2_000), _cat("Alimentação", -50_000), _cat("Moradia", -5_500)],
            "Você gastou R$ 535 a menos que em outubro, principalmente em Alimentação.",
            "menos",
        ),
        (
            150_000,
            100_000,
            [_cat("Lazer", 60_000), _cat("Alimentação", -10_000)],
            "Você gastou R$ 500 a mais que em outubro, principalmente em Lazer.",
            "mais",
        ),
        (100_020, 100_000, [_cat("Lazer", 20)], "Você gastou o mesmo que em outubro.", "igual"),
        (
            50_000,
            0,
            [],
            "Você gastou R$ 500 neste período. Não há gastos em outubro para comparar.",
            "",
        ),
        (0, 0, [], "Nenhum gasto registrado neste período.", ""),
        # Nenhuma categoria puxou na mesma direção: a frase não cita categoria.
        (
            90_000,
            100_000,
            [_cat("Lazer", 0)],
            "Você gastou R$ 100 a menos que em outubro.",
            "menos",
        ),
    ],
)
def test_frase_de_resumo(total, anterior, categorias, texto, sentido):
    frase = frase_de_resumo(total, anterior, categorias, ROTULOS)
    assert frase["texto"] == texto
    assert frase["sentido"] == sentido
    assert frase["destaque"] in frase["texto"]


# --- Gastos por categoria ---------------------------------------------------------------


def test_mes_compara_com_o_anterior_e_segue_as_regras_do_dashboard(usuario, c):
    t(usuario, c, 60_000, d(2026, 11, 3), c.mercado)
    t(usuario, c, 20_000, d(2026, 11, 4), c.alimentacao)
    t(usuario, c, 5_000, d(2026, 11, 5), c.alimentacao, tipo="entrada")  # estorno abate
    t(usuario, c, 99_000, d(2026, 11, 25), c.lazer)  # agendada: fora
    t(usuario, c, 77_000, d(2026, 11, 6), c.lazer, ignorada=True)  # ignorada: fora
    t(usuario, c, 500_000, d(2026, 11, 5), c.salario, tipo="entrada")  # receita: fora
    original = t(usuario, c, 10_000, d(2026, 11, 7), dividida=True)
    t(usuario, c, 7_000, d(2026, 11, 7), c.lazer, transacao_pai=original)
    t(usuario, c, 3_000, d(2026, 11, 7), None, transacao_pai=original)
    luz = RecorrenciaFactory(usuario=usuario, categoria=c.transporte)
    OcorrenciaFactory(recorrencia=luz, mes_referencia=NOV, status="paga", valor_centavos=4_000)
    OcorrenciaFactory(recorrencia=luz, mes_referencia=d(2026, 12, 1))  # prevista: fora
    t(usuario, c, 100_000, d(2026, 10, 10), c.mercado)
    t(usuario, c, 1_000, d(2026, 10, 11), c.lazer)

    r = analises(usuario, "mes", NOV, HOJE)
    assert _categorias(r) == {
        "Alimentação": (75_000, 100_000, -25.0),
        "Lazer": (7_000, 1_000, 600.0),
        "Transporte": (4_000, 0, None),
        "Sem categoria": (3_000, 0, None),
    }
    assert [i["nome"] for i in r["categorias"]] == [
        "Alimentação",
        "Lazer",
        "Transporte",
        "Sem categoria",
    ]
    assert (r["total_centavos"], r["anterior_centavos"]) == (89_000, 101_000)
    assert r["resumo"]["texto"] == (
        "Você gastou R$ 120 a menos que em outubro, principalmente em Alimentação."
    )
    assert r["rotulos"] == {"titulo": "Novembro × outubro", "atual": "nov", "anterior": "out"}


def test_evolucao_de_12_meses_por_categoria(usuario, c):
    t(usuario, c, 1_000, d(2025, 12, 3), c.lazer)
    t(usuario, c, 2_000, d(2026, 6, 3), c.lazer)
    t(usuario, c, 3_000, d(2026, 11, 3), c.lazer)
    t(usuario, c, 9_000, d(2025, 11, 3), c.lazer)  # 13 meses antes: fora da série
    lazer = next(i for i in analises(usuario, "mes", NOV, HOJE)["categorias"])
    serie = {p["mes"]: p["total_centavos"] for p in lazer["evolucao"]}
    assert next(iter(serie)) == d(2025, 12, 1)
    assert list(serie)[-1] == NOV
    assert len(serie) == 12
    assert (serie[d(2025, 12, 1)], serie[d(2026, 6, 1)], serie[NOV], serie[d(2026, 7, 1)]) == (
        1_000,
        2_000,
        3_000,
        0,
    )


def test_seis_meses_e_ano(usuario, c):
    t(usuario, c, 1_000, d(2026, 6, 3), c.lazer)
    t(usuario, c, 2_000, d(2026, 11, 3), c.lazer)
    t(usuario, c, 4_000, d(2026, 5, 3), c.lazer)  # 6 meses anteriores
    t(usuario, c, 8_000, d(2025, 12, 3), c.lazer)  # 6 meses anteriores / fora do ano
    t(usuario, c, 16_000, d(2026, 1, 3), c.lazer)
    t(usuario, c, 32_000, d(2025, 3, 3), c.lazer)  # mesmo intervalo de 2025
    t(usuario, c, 64_000, d(2025, 12, 20), c.transporte)  # dezembro de 2025: fora do ano

    seis = analises(usuario, "6meses", NOV, HOJE)
    assert (seis["total_centavos"], seis["anterior_centavos"]) == (
        3_000,
        4_000 + 8_000 + 16_000 + 64_000,
    )
    ano = analises(usuario, "ano", NOV, HOJE)
    assert (ano["total_centavos"], ano["anterior_centavos"]) == (
        1_000 + 2_000 + 4_000 + 16_000,
        32_000,
    )
    assert ano["rotulos"]["titulo"] == "2026 × 2025 (jan–nov)"


# --- Onde mais gasto e maiores gastos ---------------------------------------------------


def test_onde_mais_gasto_agrupa_pela_descricao_normalizada(usuario, c):
    t(usuario, c, 2_500, d(2026, 11, 3), c.transporte, descricao="UBER *TRIP 12/11")
    t(usuario, c, 3_000, d(2026, 11, 5), c.transporte, descricao="Uber trip")
    t(usuario, c, 1_500, d(2026, 11, 6), c.transporte, descricao="UBER *TRIP 06/11")
    t(usuario, c, 9_000, d(2026, 11, 8), c.mercado, descricao="Pão de Açúcar")
    t(usuario, c, 50_000, d(2026, 10, 8), c.mercado, descricao="Pão de Açúcar")  # outro mês
    t(usuario, c, 99_999, d(2026, 11, 28), c.mercado, descricao="Agendada")  # agendada
    r = analises(usuario, "mes", NOV, HOJE)
    assert [(g["chave"], g["total_centavos"], g["vezes"]) for g in r["onde_mais_gasto"]] == [
        ("pao de acucar", 9_000, 1),
        ("uber trip", 7_000, 3),
    ]
    assert r["onde_mais_gasto"][1]["descricao"] in ("UBER *TRIP 12/11", "Uber trip")
    assert r["onde_mais_gasto"][1]["categoria"] == c.transporte.pk
    assert [g["valor_centavos"] for g in r["maiores_gastos"]] == [9_000, 3_000, 2_500, 1_500]


# --- Assinaturas ------------------------------------------------------------------------


def _mensal(usuario, c, descricao, valores, dia=10, categoria=None):
    """Um gasto por mês, de agosto a novembro (None = sem gasto naquele mês)."""
    for mes, valor in zip((8, 9, 10, 11), valores, strict=True):
        if valor is not None:
            t(usuario, c, valor, d(2026, mes, dia), categoria or c.lazer, descricao=descricao)


def test_assinaturas_detectadas(usuario, c):
    _mensal(usuario, c, "NETFLIX.COM 0811", [5_590, 5_590, 5_590, 5_590])
    _mensal(usuario, c, "Spotify", [2_190, None, 2_190, 2_290])  # 3 de 4, dentro de 10%
    _mensal(usuario, c, "Academia", [9_990, 9_990, None, None])  # só 2 meses
    _mensal(usuario, c, "Mercado", [30_000, 45_000, 12_000, 60_000])  # valores diferentes
    _mensal(usuario, c, "Celular", [5_990, 5_990, 5_990, 5_990])  # já é conta fixa (nome)
    RecorrenciaFactory(usuario=usuario, nome="Celular")
    # Pagamentos vinculados a uma conta fixa (ocorrência) também ficam de fora.
    internet = RecorrenciaFactory(usuario=usuario, nome="Provedor")
    for mes in (8, 9, 10, 11):
        pago = t(usuario, c, 9_900, d(2026, mes, 5), c.lazer, descricao="Internet Vivo")
        OcorrenciaFactory(
            recorrencia=internet, mes_referencia=d(2026, mes, 1), status="paga", transacao=pago
        )

    r = analises(usuario, "mes", NOV, HOJE)
    resumido = [(a["chave"], a["valor_mensal_centavos"], a["meses"]) for a in r["assinaturas"]]
    assert resumido == [("netflix com", 5_590, 4), ("spotify", 2_190, 3)]
    netflix = r["assinaturas"][0]
    assert (netflix["dia_do_mes"], netflix["categoria"], netflix["conta"]) == (
        10,
        c.lazer.pk,
        c.conta.pk,
    )
    assert r["assinaturas_total_centavos"] == 5_590 + 2_190


def test_assinatura_ignora_meses_fora_dos_ultimos_4(usuario, c):
    for mes in (5, 6, 7):
        t(usuario, c, 2_000, d(2026, mes, 10), c.lazer, descricao="Disney")
    t(usuario, c, 2_000, d(2026, 11, 10), c.lazer, descricao="Disney")
    assert analises(usuario, "mes", NOV, HOJE)["assinaturas"] == []


# --- API --------------------------------------------------------------------------------


def test_api(cliente_autenticado, usuario, c, hoje):
    t(usuario, c, 1_000, d(2026, 11, 3), c.lazer)
    corpo = cliente_autenticado.get(URL, {"periodo": "ano", "ate": "2026-11"}).json()
    assert corpo["periodo"] == "ano"
    assert (corpo["inicio"], corpo["fim"]) == ("2026-01-01", "2026-11-30")
    assert corpo["categorias"][0]["nome"] == "Lazer"
    assert cliente_autenticado.get(URL).json()["periodo"] == "mes"


@pytest.mark.parametrize("params", [{"periodo": "semana"}, {"ate": "2026-13"}])
def test_api_parametros_invalidos(cliente_autenticado, params):
    assert cliente_autenticado.get(URL, params).status_code == 400


def test_api_exige_autenticacao(api_client):
    assert api_client.get(URL).status_code == 401


def test_analises_nao_misturam_usuarios(cliente_autenticado, outro_usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=outro_usuario)
    categoria = CategoriaFactory(usuario=outro_usuario)
    for mes in (8, 9, 10, 11):
        TransacaoFactory(
            usuario=outro_usuario,
            conta=conta,
            categoria=categoria,
            data=d(2026, mes, 10),
            descricao="Netflix",
            valor_centavos=5_590,
        )
    OcorrenciaFactory(
        recorrencia=RecorrenciaFactory(usuario=outro_usuario, categoria=categoria),
        mes_referencia=NOV,
        status="paga",
    )
    corpo = cliente_autenticado.get(URL, {"periodo": "ano"}).json()
    for lista in ("categorias", "onde_mais_gasto", "maiores_gastos", "assinaturas"):
        assert corpo[lista] == [], lista
    assert corpo["total_centavos"] == 0
