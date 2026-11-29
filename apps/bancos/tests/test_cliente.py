"""Cliente HTTP da Pluggy com respx: nenhuma chamada sai para a rede."""

import datetime
import json
from decimal import Decimal

import httpx
import pytest
import respx

from apps.bancos.pluggy import (
    ClientePluggy,
    CredenciaisInvalidas,
    ErroPluggy,
    NaoEncontrado,
    SegredoExpirado,
)
from apps.bancos.pluggy import cliente as modulo

from .dados import carregar

BASE = "https://api.pluggy.teste"


@pytest.fixture
def api():
    with respx.mock(base_url=BASE, assert_all_called=False, assert_all_mocked=True) as mock:
        mock.post("/auth").mock(return_value=httpx.Response(200, json={"apiKey": "chave-1"}))
        yield mock


@pytest.fixture
def esperas():
    return []


@pytest.fixture
def cliente(esperas):
    c = ClientePluggy(dormir=esperas.append)
    yield c
    c.fechar()


def test_autentica_e_envia_api_key(api, cliente):
    rota = api.get("/items/i1").mock(return_value=httpx.Response(200, json={"id": "i1"}))
    assert cliente.obter_item("i1") == {"id": "i1"}
    auth = api.calls[0].request
    assert json.loads(auth.content) == {
        "clientId": "client-id-de-teste",
        "clientSecret": "client-secret-de-teste",
    }
    assert rota.calls.last.request.headers["X-API-KEY"] == "chave-1"


def test_api_key_fica_em_cache_ate_perto_de_vencer(api, cliente, monkeypatch):
    api.get("/items/i1").mock(return_value=httpx.Response(200, json={"id": "i1"}))
    agora = datetime.datetime(2026, 11, 20, 12, 0, tzinfo=datetime.UTC)
    monkeypatch.setattr(modulo, "_agora", lambda: agora)
    cliente.obter_item("i1")
    cliente.obter_item("i1")
    # Outra instância no mesmo processo reaproveita a key.
    with ClientePluggy() as outro:
        outro.obter_item("i1")
    assert api.routes[0].call_count == 1

    # A 9 min do vencimento (2 h), renova.
    monkeypatch.setattr(modulo, "_agora", lambda: agora + datetime.timedelta(minutes=111))
    cliente.obter_item("i1")
    assert api.routes[0].call_count == 2


def test_renova_a_api_key_uma_vez_em_401(api, cliente):
    api.get("/items/i1").mock(
        side_effect=[httpx.Response(401, json={"message": "expired"}), httpx.Response(200, json={})]
    )
    assert cliente.obter_item("i1") == {}
    assert api.routes[0].call_count == 2  # auth inicial + renovação


def test_401_persistente_vira_credenciais_invalidas(api, cliente):
    api.get("/items/i1").mock(return_value=httpx.Response(401, json={"message": "no"}))
    with pytest.raises(CredenciaisInvalidas):
        cliente.obter_item("i1")


def test_client_secret_expirado_nao_tenta_de_novo(cliente):
    with respx.mock(base_url=BASE) as api:
        auth = api.post("/auth").mock(
            return_value=httpx.Response(
                401, json={"code": 401, "codeDescription": "CLIENT_SECRET_EXPIRED"}
            )
        )
        with pytest.raises(SegredoExpirado) as erro:
            cliente.obter_item("i1")
    assert auth.call_count == 1
    assert erro.value.codigo == "CLIENT_SECRET_EXPIRED"
    assert "client-secret-de-teste" not in str(erro.value)


@pytest.mark.parametrize("status", [429, 500, 502, 503])
def test_retry_com_backoff_em_429_e_5xx(api, cliente, esperas, status):
    rota = api.get("/items/i1").mock(
        side_effect=[
            httpx.Response(status),
            httpx.Response(status, headers={"Retry-After": "7"}),
            httpx.Response(200, json={"id": "i1"}),
        ]
    )
    assert cliente.obter_item("i1") == {"id": "i1"}
    assert rota.call_count == 3
    assert len(esperas) == 2
    assert esperas[1] == 7.0  # respeita o Retry-After


def test_desiste_depois_das_tentativas(api, esperas):
    rota = api.get("/items/i1").mock(return_value=httpx.Response(503))
    with ClientePluggy(dormir=esperas.append, tentativas=3) as c, pytest.raises(ErroPluggy) as e:
        c.obter_item("i1")
    assert rota.call_count == 3
    assert e.value.status == 503


def test_retry_em_erro_de_rede(api, cliente, esperas):
    rota = api.get("/items/i1").mock(
        side_effect=[httpx.ConnectTimeout("lento"), httpx.Response(200, json={"id": "i1"})]
    )
    assert cliente.obter_item("i1")["id"] == "i1"
    assert rota.call_count == 2
    assert len(esperas) == 1


def test_404_nao_tem_retry(api, cliente):
    rota = api.get("/items/x").mock(return_value=httpx.Response(404, json={}))
    with pytest.raises(NaoEncontrado):
        cliente.obter_item("x")
    assert rota.call_count == 1


def test_contas_paginadas(api, cliente):
    rota = api.get("/accounts").mock(
        side_effect=[
            httpx.Response(200, json={"page": 1, "totalPages": 2, "results": [{"id": "a"}]}),
            httpx.Response(200, json={"page": 2, "totalPages": 2, "results": [{"id": "b"}]}),
        ]
    )
    assert [c["id"] for c in cliente.listar_contas("item-1")] == ["a", "b"]
    paginas = [dict(c.request.url.params) for c in rota.calls]
    assert paginas == [{"itemId": "item-1", "page": "1"}, {"itemId": "item-1", "page": "2"}]


def test_transacoes_v2_seguem_o_cursor(api, cliente):
    primeira = carregar("transacoes_corrente")
    primeira["next"] = "?accountId=acc-1&after=cursor-2"
    primeira_texto = json.dumps(primeira, default=str)
    rota = api.get("/v2/transactions").mock(
        side_effect=[
            httpx.Response(200, text=primeira_texto),
            httpx.Response(200, json={"results": [{"id": "ultima", "amount": 1.5}], "next": None}),
        ]
    )
    resultado = list(cliente.iterar_transacoes("acc-1", datetime.date(2026, 1, 1)))
    assert [t["id"] for t in resultado][-1] == "ultima"
    assert len(resultado) == len(primeira["results"]) + 1
    assert dict(rota.calls[0].request.url.params) == {
        "accountId": "acc-1",
        "dateFrom": "2026-01-01",
    }
    assert dict(rota.calls[1].request.url.params) == {"accountId": "acc-1", "after": "cursor-2"}
    # Números do JSON viram Decimal, nunca float.
    assert resultado[-1]["amount"] == Decimal("1.5")
    assert isinstance(resultado[-1]["amount"], Decimal)


def test_connect_token_manda_opcoes_dentro_de_options(api, cliente):
    rota = api.post("/connect_token").mock(
        return_value=httpx.Response(200, json={"accessToken": "tok"})
    )
    token = cliente.criar_connect_token("user-1", webhook_url="https://api.x/webhook/s/")
    assert token == "tok"
    assert json.loads(rota.calls.last.request.content) == {
        "options": {
            "clientUserId": "user-1",
            "avoidDuplicates": True,
            "webhookUrl": "https://api.x/webhook/s/",
        }
    }


def test_repr_nao_mostra_credenciais(cliente):
    assert "secret" not in repr(cliente)
    assert "client-id" not in repr(cliente)
