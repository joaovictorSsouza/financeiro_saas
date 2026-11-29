import datetime
from decimal import Decimal

import pytest

from apps.bancos.services import conversao
from apps.bancos.services.categorias import deve_ignorar, nome_padrao


@pytest.mark.parametrize(
    ("valor", "esperado"),
    [(Decimal("212.45"), 21245), ("0.005", 1), (Decimal("-1.235"), -124), (10, 1000), (None, None)],
)
def test_centavos(valor, esperado):
    assert conversao.centavos(valor) == esperado


def test_data_meia_noite_utc_fica_no_mesmo_dia(settings):
    assert conversao.data_da_transacao("2026-11-10T00:00:00.000Z") == datetime.date(2026, 11, 10)
    # 01:30 UTC = 22:30 do dia anterior em São Paulo.
    assert conversao.data_da_transacao("2026-11-10T01:30:00Z") == datetime.date(2026, 11, 9)
    assert conversao.data_da_transacao("lixo") is None


def test_parcela_invalida_vira_nula():
    meta = {"creditCardMetadata": {"installmentNumber": 5, "totalInstallments": 3}}
    assert conversao.parcelas(meta) == (None, None)


def test_valor_zero_nao_e_importado():
    assert conversao.campos_da_transacao({"amount": 0, "date": "2026-11-10"}, False) is None


@pytest.mark.parametrize(
    ("nome", "pai", "esperado"),
    [
        ("Groceries", "Food and drinks", "Mercado"),
        ("Food delivery", "Food and drinks", "Delivery"),
        ("Eating out", "Food and drinks", "Restaurante"),
        ("Salary", "Income", "Salário"),
        ("Rent", "Housing", "Moradia"),
        ("Transfer - TED", "Transfers", None),
        ("Same person transfer - PIX", "", None),
        ("Credit card payment", "Transfers", None),
        ("Current account fee", "Bank fees", None),  # "rent" dentro de "current" não casa
        ("", "", None),
    ],
)
def test_mapeamento_padrao(nome, pai, esperado):
    assert nome_padrao(nome, pai) == esperado


def test_deve_ignorar():
    assert deve_ignorar({"category": "Credit card payment"})
    assert deve_ignorar({"category": "Same person transfer - TED"})
    assert deve_ignorar({"category": None, "operationType": "PAGAMENTO_FATURA"})
    assert not deve_ignorar({"category": "Transfer - PIX"})
    assert not deve_ignorar({"category": None})
