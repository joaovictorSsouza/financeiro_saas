"""API do planejamento: saldo de hoje nas contas, dias da fatura, "pagar fatura"
(transferência ligada), transações agendadas e o fim do mês."""

import datetime

import pytest

from apps.financas.models import Transacao
from apps.financas.services.transacoes import criar_transacao

from .factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    TransacaoFactory,
)

pytestmark = pytest.mark.django_db
d = datetime.date
CONTAS = "/api/v1/contas/"
TRANSACOES = "/api/v1/transacoes/"
TRANSFERENCIAS = "/api/v1/transferencias/"
FIM_DO_MES = "/api/v1/dashboard/fim-do-mes/"


@pytest.fixture
def corrente(usuario):
    return ContaFinanceiraFactory(usuario=usuario, nome="Corrente", saldo_centavos=100_000)


@pytest.fixture
def cartao(usuario):
    return ContaFinanceiraFactory(
        usuario=usuario,
        nome="Visa",
        tipo="cartao_credito",
        saldo_centavos=0,
        dia_fechamento=5,
        dia_vencimento=15,
    )


def saldo_api(cliente, conta):
    return cliente.get(f"{CONTAS}{conta.pk}/").json()["saldo_centavos"]


# --- contas ----------------------------------------------------------------------------


def test_saldo_da_conta_e_o_de_hoje_sem_as_agendadas(cliente_autenticado, usuario, corrente, hoje):
    criar_transacao(
        usuario, conta=corrente, data=hoje, descricao="Hoje", valor_centavos=1_000, tipo="saida"
    )
    criar_transacao(
        usuario,
        conta=corrente,
        data=hoje + datetime.timedelta(days=3),
        descricao="Agendada",
        valor_centavos=5_000,
        tipo="saida",
    )
    assert saldo_api(cliente_autenticado, corrente) == 99_000
    [conta] = cliente_autenticado.get(CONTAS).json()["results"]
    assert conta["saldo_centavos"] == 99_000


def test_patch_nao_muda_o_saldo(cliente_autenticado, usuario, corrente, hoje):
    """O saldo só muda por "Ajustar saldo"; o PATCH com o saldo atual (clientes antigos
    mandam sempre) é aceito e não mexe na âncora."""
    TransacaoFactory(usuario=usuario, conta=corrente, data=hoje, valor_centavos=1_000)
    url = f"{CONTAS}{corrente.pk}/"
    resposta = cliente_autenticado.patch(url, {"saldo_centavos": 50_000})
    assert resposta.status_code == 400
    assert "Ajustar saldo" in resposta.json()["saldo_centavos"][0]
    resposta = cliente_autenticado.patch(url, {"saldo_centavos": 99_000, "nome": "Nova"})
    assert resposta.status_code == 200, resposta.json()
    corrente.refresh_from_db()
    assert (corrente.nome, corrente.saldo_inicial_centavos, corrente.data_ancora) == (
        "Nova",
        100_000,
        None,
    )


def test_criar_conta_com_saldo_e_dias_do_cartao(cliente_autenticado):
    resposta = cliente_autenticado.post(
        CONTAS,
        {
            "nome": "Master",
            "tipo": "cartao_credito",
            "saldo_centavos": -12_000,
            "dia_fechamento": 3,
            "dia_vencimento": 10,
        },
    )
    assert resposta.status_code == 201, resposta.json()
    corpo = resposta.json()
    assert (corpo["saldo_centavos"], corpo["dia_fechamento"], corpo["dia_vencimento"]) == (
        -12_000,
        3,
        10,
    )


@pytest.mark.parametrize(
    "dados",
    [
        {"tipo": "corrente", "dia_fechamento": 3, "dia_vencimento": 10},
        {"tipo": "cartao_credito", "dia_vencimento": 10},
        {"tipo": "cartao_credito", "dia_fechamento": 32, "dia_vencimento": 10},
    ],
)
def test_dias_da_fatura_validados(cliente_autenticado, dados):
    resposta = cliente_autenticado.post(CONTAS, {"nome": "X", **dados})
    assert resposta.status_code == 400, resposta.json()


def test_deixar_de_ser_cartao_limpa_os_dias(cliente_autenticado, cartao):
    resposta = cliente_autenticado.patch(f"{CONTAS}{cartao.pk}/", {"tipo": "corrente"})
    assert resposta.status_code == 200, resposta.json()
    assert (resposta.json()["dia_fechamento"], resposta.json()["dia_vencimento"]) == (None, None)


def test_saldo_de_conta_pluggy_nao_muda(cliente_autenticado, usuario):
    conta = ContaFinanceiraFactory(
        usuario=usuario, saldo_centavos=500, pluggy_account_id="conta-pluggy-1"
    )
    resposta = cliente_autenticado.patch(f"{CONTAS}{conta.pk}/", {"saldo_centavos": 1})
    assert resposta.status_code == 400
    assert saldo_api(cliente_autenticado, conta) == 500


def test_proxima_fatura_do_cartao(cliente_autenticado, usuario, cartao, hoje):
    criar_transacao(
        usuario,
        conta=cartao,
        data=d(2026, 11, 10),
        descricao="Compra",
        valor_centavos=20_000,
        tipo="saida",
    )
    resposta = cliente_autenticado.get(f"{CONTAS}{cartao.pk}/fatura/")
    assert resposta.status_code == 200
    assert resposta.json() == {
        "conta": str(cartao.pk),
        "fechamento": "2026-12-05",
        "vencimento": "2026-12-15",
        "valor_centavos": 20_000,
        "fechada": False,
        "dias_configurados": True,
    }


def test_fatura_de_conta_que_nao_e_cartao_e_204(cliente_autenticado, corrente):
    assert cliente_autenticado.get(f"{CONTAS}{corrente.pk}/fatura/").status_code == 204


def test_fatura_de_cartao_alheio_e_404(cliente_autenticado, outro_usuario):
    alheio = ContaFinanceiraFactory(usuario=outro_usuario, tipo="cartao_credito")
    assert cliente_autenticado.get(f"{CONTAS}{alheio.pk}/fatura/").status_code == 404


# --- pagar fatura (transferência ligada) ------------------------------------------------


def pagar(cliente, origem, destino, valor=20_000, data="2026-12-10", **extra):
    return cliente.post(
        TRANSFERENCIAS,
        {
            "origem": str(origem.pk),
            "destino": str(destino.pk),
            "valor_centavos": valor,
            "data": data,
            **extra,
        },
    )


def test_pagar_fatura_cria_as_duas_pernas_ignoradas_e_ligadas(
    cliente_autenticado, corrente, cartao, hoje
):
    resposta = pagar(cliente_autenticado, corrente, cartao, data="2026-11-20")
    assert resposta.status_code == 201, resposta.json()
    saida, entrada = resposta.json()["saida"], resposta.json()["entrada"]
    assert (saida["tipo"], saida["conta"], saida["ignorada"]) == ("saida", str(corrente.pk), True)
    assert (entrada["tipo"], entrada["conta"], entrada["ignorada"]) == (
        "entrada",
        str(cartao.pk),
        True,
    )
    assert saida["transferencia"] == entrada["transferencia"] is not None
    assert saida["transferencia_conta"] == str(cartao.pk)
    assert entrada["transferencia_conta"] == str(corrente.pk)
    assert saida["descricao"] == "Pagamento da fatura Visa"
    assert (saida["categoria"], saida["agendada"]) == (None, False)
    assert saldo_api(cliente_autenticado, corrente) == 80_000
    assert saldo_api(cliente_autenticado, cartao) == 20_000
    # Não conta como despesa nem como receita.
    resumo = cliente_autenticado.get("/api/v1/dashboard/resumo/", {"mes": "2026-11"}).json()
    assert (resumo["receitas_mes"], resumo["despesas_mes"]) == (0, 0)


def test_pagar_fatura_com_data_futura_fica_agendado(cliente_autenticado, corrente, cartao, hoje):
    resposta = pagar(cliente_autenticado, corrente, cartao, data="2026-12-10")
    assert resposta.json()["saida"]["agendada"] is True
    assert saldo_api(cliente_autenticado, corrente) == 100_000


def test_editar_uma_perna_muda_valor_e_data_da_outra(cliente_autenticado, corrente, cartao, hoje):
    corpo = pagar(cliente_autenticado, corrente, cartao).json()
    resposta = cliente_autenticado.patch(
        f"{TRANSACOES}{corpo['saida']['id']}/",
        {"valor_centavos": 12_000, "data": "2026-12-12", "descricao": "Fatura de novembro"},
    )
    assert resposta.status_code == 200, resposta.json()
    entrada = Transacao.objects.get(pk=corpo["entrada"]["id"])
    assert (entrada.valor_centavos, entrada.data) == (12_000, d(2026, 12, 12))
    assert entrada.descricao == "Pagamento da fatura Visa"  # a descrição é de cada perna


@pytest.mark.parametrize(
    "mudanca", [{"tipo": "entrada"}, {"ignorada": False}, {"categoria": "CATEGORIA"}]
)
def test_perna_de_transferencia_trava_tipo_ignorada_e_categoria(
    cliente_autenticado, usuario, corrente, cartao, hoje, mudanca
):
    corpo = pagar(cliente_autenticado, corrente, cartao).json()
    if mudanca.get("categoria") == "CATEGORIA":
        mudanca = {"categoria": str(CategoriaFactory(usuario=usuario).pk)}
    resposta = cliente_autenticado.patch(f"{TRANSACOES}{corpo['saida']['id']}/", mudanca)
    assert resposta.status_code == 400


def test_apagar_uma_perna_apaga_a_outra(cliente_autenticado, corrente, cartao, hoje):
    corpo = pagar(cliente_autenticado, corrente, cartao).json()
    assert cliente_autenticado.delete(f"{TRANSACOES}{corpo['entrada']['id']}/").status_code == 204
    assert not Transacao.objects.filter(pk__in=[corpo["saida"]["id"], corpo["entrada"]["id"]])


def test_transferencia_nao_pode_ser_dividida(cliente_autenticado, usuario, corrente, cartao, hoje):
    corpo = pagar(cliente_autenticado, corrente, cartao).json()
    categoria = CategoriaFactory(usuario=usuario)
    resposta = cliente_autenticado.post(
        f"{TRANSACOES}{corpo['saida']['id']}/dividir/",
        {"itens": [{"valor_centavos": 10_000, "categoria": str(categoria.pk)}] * 2},
        format="json",
    )
    assert resposta.status_code == 400


@pytest.mark.parametrize("caso", ["mesma_conta", "origem_cartao", "valor_zero"])
def test_transferencia_invalida(cliente_autenticado, corrente, cartao, caso):
    if caso == "mesma_conta":
        resposta = pagar(cliente_autenticado, corrente, corrente)
    elif caso == "origem_cartao":
        resposta = pagar(cliente_autenticado, cartao, corrente)
    else:
        resposta = pagar(cliente_autenticado, corrente, cartao, valor=0)
    assert resposta.status_code == 400


def test_transferencia_com_conta_alheia_e_400(cliente_autenticado, outro_usuario, corrente):
    alheio = ContaFinanceiraFactory(usuario=outro_usuario, tipo="cartao_credito")
    assert pagar(cliente_autenticado, corrente, alheio).status_code == 400
    assert pagar(cliente_autenticado, alheio, corrente).status_code == 400
    assert not Transacao.objects.exists()


def test_transferencia_exige_autenticacao(api_client):
    assert api_client.post(TRANSFERENCIAS, {}).status_code == 401


# --- agendadas na lista e nas ocorrências ------------------------------------------------


def test_transacao_com_data_futura_vem_marcada_como_agendada(
    cliente_autenticado, usuario, corrente, hoje
):
    TransacaoFactory(usuario=usuario, conta=corrente, data=d(2026, 11, 21))
    TransacaoFactory(usuario=usuario, conta=corrente, data=hoje)
    corpo = cliente_autenticado.get(TRANSACOES, {"mes": "2026-11"}).json()
    assert sorted(t["agendada"] for t in corpo["results"]) == [False, True]


def test_ocorrencia_quitada_por_agendada_aparece_como_agendada(
    cliente_autenticado, usuario, corrente, hoje
):
    oc = OcorrenciaFactory(recorrencia__usuario=usuario)
    t = TransacaoFactory(usuario=usuario, conta=corrente, data=d(2026, 11, 28), valor_centavos=1)
    resposta = cliente_autenticado.post(
        f"/api/v1/ocorrencias/{oc.pk}/marcar-paga/", {"transacao": str(t.pk)}
    )
    assert resposta.json()["status"] == "agendada"
    lista = cliente_autenticado.get("/api/v1/ocorrencias/", {"status": "agendada"}).json()
    assert [o["id"] for o in lista["results"]] == [str(oc.pk)]


# --- fim do mês --------------------------------------------------------------------------


def test_fim_do_mes_exige_autenticacao(api_client):
    assert api_client.get(FIM_DO_MES).status_code == 401


def test_fim_do_mes_so_traz_dados_do_usuario(cliente_autenticado, usuario, outro_usuario, hoje):
    meu = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=10_000)
    alheia = ContaFinanceiraFactory(usuario=outro_usuario, saldo_centavos=999_999)
    TransacaoFactory(usuario=outro_usuario, conta=alheia, data=d(2026, 11, 25))
    OcorrenciaFactory(recorrencia__usuario=outro_usuario)
    TransacaoFactory(usuario=usuario, conta=meu, data=d(2026, 11, 26), valor_centavos=2_000)
    resposta = cliente_autenticado.get(FIM_DO_MES, {"mes": "2026-11"})
    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["detalhamento"]["saldo_fim"] == 8_000
    assert [a["conta"] for a in corpo["agendadas"]] == [str(meu.pk)]
    assert corpo["ocorrencias"] == []
