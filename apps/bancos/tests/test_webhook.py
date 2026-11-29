import hashlib
import hmac
import json
import time

import pytest

from apps.bancos.models import ConexaoPluggy, EventoWebhook
from apps.bancos.services.webhook import assinatura_valida

from .factories import ConexaoPluggyFactory

pytestmark = pytest.mark.django_db
SEGREDO = "segredo-do-webhook-de-teste-com-tamanho-suficiente"
URL = f"/api/v1/bancos/webhook/{SEGREDO}/"
ASSINATURA = "whsec_" + "ab" * 32


def postar(api_client, payload, url=URL, **headers):
    return api_client.post(
        url, data=json.dumps(payload), content_type="application/json", **headers
    )


def evento(conexao, nome="item/updated", **extra):
    return {
        "event": nome,
        "eventId": extra.pop("eventId", f"ev-{nome}-{conexao.pk}"),
        "itemId": conexao.pluggy_item_id,
        "clientId": "client-id-de-teste",
        **extra,
    }


def assinar(corpo: bytes, segredo=ASSINATURA, t=None) -> str:
    t = int(time.time()) if t is None else t
    v1 = hmac.new(segredo.encode(), f"{t}.".encode() + corpo, hashlib.sha256).hexdigest()
    return f"t={t},v1={v1}"


@pytest.fixture
def conexao(db):
    return ConexaoPluggyFactory()


# --- Origem ------------------------------------------------------------------------------


def test_segredo_errado_na_url_e_rejeitado(api_client, conexao, fila):
    resposta = postar(api_client, evento(conexao), url="/api/v1/bancos/webhook/errado/")
    assert resposta.status_code == 401
    assert fila == []
    assert not EventoWebhook.objects.exists()


def test_webhook_desligado_sem_segredo(api_client, conexao, settings, fila):
    settings.PLUGGY_WEBHOOK_SECRET = ""
    assert postar(api_client, evento(conexao)).status_code == 404


def test_client_id_de_outra_aplicacao_e_rejeitado(api_client, conexao, fila):
    resposta = postar(api_client, evento(conexao, clientId="outra-aplicacao"))
    assert resposta.status_code == 401
    assert fila == []


def test_payload_invalido(api_client, fila):
    assert postar(api_client, {"event": "item/updated"}).status_code == 400
    resposta = api_client.post(URL, data="nao-json", content_type="application/json")
    assert resposta.status_code == 400


def test_assinatura_obrigatoria_quando_configurada(api_client, conexao, settings, fila):
    settings.PLUGGY_WEBHOOK_SIGNING_SECRET = ASSINATURA
    payload = evento(conexao)
    assert postar(api_client, payload).status_code == 401  # sem header
    corpo = json.dumps(payload).encode()
    errada = assinar(corpo, segredo="whsec_" + "00" * 32)
    assert postar(api_client, payload, HTTP_X_PLUGGY_SIGNATURE=errada).status_code == 401
    assert fila == []
    certa = assinar(corpo)
    assert postar(api_client, payload, HTTP_X_PLUGGY_SIGNATURE=certa).status_code == 200
    assert fila == [("tarefa_sincronizar", str(conexao.pk), "webhook")]


def test_assinatura_antiga_e_rejeitada():
    corpo = b'{"a": 1}'
    agora = 1_795_000_000
    assert assinatura_valida(corpo, assinar(corpo, t=agora), ASSINATURA, agora=agora + 60)
    assert not assinatura_valida(corpo, assinar(corpo, t=agora), ASSINATURA, agora=agora + 301)
    assert not assinatura_valida(corpo + b" ", assinar(corpo, t=agora), ASSINATURA, agora=agora)
    assert not assinatura_valida(corpo, "lixo", ASSINATURA, agora=agora)


def test_segredo_nao_aparece_no_log(api_client, conexao, caplog, fila):
    import logging

    from apps.core.logs import MascararSegredos

    registro = logging.LogRecord(
        "gunicorn.access", logging.INFO, "", 0, '"POST %s HTTP/1.1" 401', (URL,), None
    )
    MascararSegredos().filter(registro)
    assert SEGREDO not in registro.getMessage()
    assert "/bancos/webhook/***/" in registro.getMessage()


# --- Eventos -----------------------------------------------------------------------------


def test_item_updated_enfileira_sincronizacao(api_client, conexao, fila):
    resposta = postar(api_client, evento(conexao))
    assert resposta.status_code == 200
    assert fila == [("tarefa_sincronizar", str(conexao.pk), "webhook")]


def test_evento_repetido_e_idempotente(api_client, conexao, fila):
    payload = evento(conexao, eventId="ev-123")
    assert postar(api_client, payload).json()["resultado"] == "sincronizacao enfileirada"
    assert postar(api_client, payload).json()["resultado"] == "duplicado"
    assert len(fila) == 1
    assert EventoWebhook.objects.filter(event_id="ev-123").count() == 1


def test_eventos_seguidos_viram_uma_sincronizacao(api_client, conexao, fila):
    postar(api_client, evento(conexao, "transactions/created", eventId="a"))
    resposta = postar(api_client, evento(conexao, "transactions/updated", eventId="b"))
    assert resposta.json()["resultado"] == "sincronizacao ja na fila"
    assert len(fila) == 1


def test_transactions_deleted_enfileira_remocao(api_client, conexao, fila):
    payload = evento(conexao, "transactions/deleted", transactionIds=["t1", "t2"])
    postar(api_client, payload)
    assert fila == [("tarefa_remover_transacoes", str(conexao.pk), ["t1", "t2"])]


def test_item_deleted_desativa_a_conexao(api_client, conexao, fila):
    postar(api_client, evento(conexao, "item/deleted"))
    conexao.refresh_from_db()
    assert not conexao.ativa
    assert fila == []


def test_item_desconhecido_com_client_user_id_vincula(api_client, fila, usuario):
    payload = {
        "event": "item/created",
        "eventId": "ev-novo",
        "itemId": "item-novo",
        "clientUserId": str(usuario.pk),
    }
    postar(api_client, payload)
    assert fila == [("tarefa_vincular_por_webhook", "item-novo", str(usuario.pk))]


def test_item_desconhecido_sem_dono_e_ignorado(api_client, fila):
    resposta = postar(api_client, {"event": "item/updated", "eventId": "x", "itemId": "nada"})
    assert resposta.status_code == 200
    assert resposta.json()["resultado"] == "item desconhecido"
    assert fila == []


# --- Isolamento --------------------------------------------------------------------------


def test_evento_de_um_item_so_mexe_na_conexao_dele(api_client, conexao, outro_usuario, fila):
    outra = ConexaoPluggyFactory(usuario=outro_usuario)
    postar(api_client, evento(conexao, "item/deleted"))
    outra.refresh_from_db()
    assert outra.ativa
    postar(api_client, evento(outra, "transactions/deleted", transactionIds=["t1"]))
    assert fila == [("tarefa_remover_transacoes", str(outra.pk), ["t1"])]


def test_client_user_id_divergente_nao_mexe_em_nada(api_client, conexao, outro_usuario, fila):
    payload = evento(conexao, "item/deleted", clientUserId=str(outro_usuario.pk))
    assert postar(api_client, payload).json()["resultado"] == "usuario divergente"
    assert ConexaoPluggy.objects.get(pk=conexao.pk).ativa
    assert fila == []
