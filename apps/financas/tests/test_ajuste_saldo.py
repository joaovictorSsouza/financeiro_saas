"""Ajustar saldo: âncora no início de hoje, histórico, conta da Pluggy, isolamento e conta
nova ancorada no dia da criação."""

import datetime

import pytest

from apps.financas.models import AjusteSaldo
from apps.financas.services.transacoes import criar_transacao

from .factories import CategoriaFactory, ContaFinanceiraFactory

pytestmark = pytest.mark.django_db
d = datetime.date
CONTAS = "/api/v1/contas/"
TRANSACOES = "/api/v1/transacoes/"


def ajustar(cliente, conta, saldo):
    return cliente.post(f"{CONTAS}{conta.pk}/ajustar-saldo/", {"saldo_centavos": saldo})


def saida(usuario, conta, valor, data):
    return criar_transacao(
        usuario, conta=conta, data=data, descricao="Gasto", valor_centavos=valor, tipo="saida"
    )


def test_ajustar_saldo_redefine_a_ancora_e_guarda_o_historico(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_inicial_centavos=5)
    saida(usuario, conta, 1_000, d(2026, 11, 2))
    saida(usuario, conta, 500, hoje)
    resposta = ajustar(cliente_autenticado, conta, 130_000)
    assert resposta.status_code == 200, resposta.json()
    corpo = resposta.json()
    assert (corpo["saldo_centavos"], corpo["data_ancora"]) == (130_000, "2026-11-20")

    conta.refresh_from_db()
    assert (conta.saldo_inicial_centavos, conta.data_ancora) == (130_500, hoje)
    assert conta.transacoes.count() == 2  # nada é apagado
    ajuste = AjusteSaldo.objects.get()
    assert (ajuste.usuario, ajuste.conta, ajuste.data) == (usuario, conta, hoje)
    assert (ajuste.saldo_anterior_centavos, ajuste.saldo_novo_centavos) == (5 - 1_500, 130_000)
    assert (ajuste.ancora_anterior_centavos, ajuste.data_ancora_anterior) == (5, None)

    [item] = cliente_autenticado.get(f"{CONTAS}{conta.pk}/ajustes/").json()
    assert item["saldo_novo_centavos"] == 130_000
    assert item["diferenca_centavos"] == 130_000 - (5 - 1_500)


def test_ajustar_saldo_negativo_e_permitido(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario)
    assert ajustar(cliente_autenticado, conta, -2_000).json()["saldo_centavos"] == -2_000


def test_ajustar_saldo_exige_o_valor(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario)
    assert cliente_autenticado.post(f"{CONTAS}{conta.pk}/ajustar-saldo/", {}).status_code == 400


def test_conta_da_pluggy_nao_ajusta(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario, pluggy_account_id="p-1", saldo_centavos=10)
    resposta = ajustar(cliente_autenticado, conta, 99)
    assert resposta.status_code == 400
    assert not AjusteSaldo.objects.exists()


def test_nao_ajusta_nem_ve_o_historico_da_conta_de_outro(cliente_autenticado, outro_usuario, hoje):
    alheia = ContaFinanceiraFactory(usuario=outro_usuario, saldo_inicial_centavos=1_000)
    assert ajustar(cliente_autenticado, alheia, 5).status_code == 404
    assert cliente_autenticado.get(f"{CONTAS}{alheia.pk}/ajustes/").status_code == 404
    alheia.refresh_from_db()
    assert (alheia.saldo_inicial_centavos, alheia.data_ancora) == (1_000, None)
    assert not AjusteSaldo.objects.exists()


def test_conta_nova_ancora_no_dia_da_criacao(cliente_autenticado, usuario, hoje):
    """O saldo informado ao criar é o de hoje: um lançamento retroativo, depois, não muda
    o saldo de hoje (e nem conta duas vezes)."""
    resposta = cliente_autenticado.post(CONTAS, {"nome": "Nubank", "saldo_centavos": 130_000})
    assert resposta.status_code == 201, resposta.json()
    assert resposta.json()["data_ancora"] == "2026-11-20"
    conta_id = resposta.json()["id"]
    categoria = CategoriaFactory(usuario=usuario)
    for data in ("2026-11-10", "2026-11-20"):
        criada = cliente_autenticado.post(
            TRANSACOES,
            {
                "conta": conta_id,
                "data": data,
                "descricao": "Mercado",
                "valor_centavos": 1_000,
                "tipo": "saida",
                "categoria": str(categoria.pk),
            },
        )
        assert criada.status_code == 201, criada.json()
    assert cliente_autenticado.get(f"{CONTAS}{conta_id}/").json()["saldo_centavos"] == 129_000


def test_lancamento_sem_conta_e_recusado(cliente_autenticado, usuario, hoje):
    """Não existe lançamento sem conta (ele sumiria do saldo em silêncio): a API recusa."""
    resposta = cliente_autenticado.post(
        TRANSACOES,
        {"data": "2026-11-20", "descricao": "X", "valor_centavos": 100, "tipo": "saida"},
    )
    assert resposta.status_code == 400
    assert "conta" in resposta.json()
