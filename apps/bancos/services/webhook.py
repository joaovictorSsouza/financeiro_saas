"""Webhook da Pluggy (https://docs.pluggy.ai/docs/webhooks).

Origem: (1) segredo longo no path da URL (`PLUGGY_WEBHOOK_SECRET`), porque um `webhookUrl`
passado no connect token não envia headers customizados; (2) com
`PLUGGY_WEBHOOK_SIGNING_SECRET` definido, a assinatura `X-Pluggy-Signature` (HMAC-SHA256 de
"<t>.<corpo bruto>", t até 5 min de diferença) é obrigatória.

O payload é só um sinal: o worker relê o item na Pluggy. A resposta é rápida (a Pluggy
espera 2xx em até 10 s) e eventos repetidos (mesmo `eventId`) não são processados de novo.
"""

import hashlib
import hmac
import logging
import time

from django.conf import settings
from django.db import IntegrityError, transaction

from ..models import ConexaoPluggy, EventoWebhook, SincronizacaoLog
from ..tarefas import (
    enfileirar_remocao_de_transacoes,
    enfileirar_sincronizacao,
    enfileirar_vinculo_por_webhook,
)

logger = logging.getLogger(__name__)

TOLERANCIA_ASSINATURA = 5 * 60  # segundos

EVENTOS_DE_SINCRONIZACAO = {
    "item/created",
    "item/updated",
    "item/error",
    "item/waiting_user_action",
    "item/waiting_user_input",
    "item/login_succeeded",
    "transactions/created",
    "transactions/updated",
}
EVENTOS_DE_ITEM_NOVO = {"item/created", "item/updated", "item/login_succeeded"}


def segredo_da_url_valido(segredo: str) -> bool:
    esperado = settings.PLUGGY_WEBHOOK_SECRET
    return bool(esperado) and hmac.compare_digest(segredo.encode(), esperado.encode())


def assinatura_valida(corpo: bytes, cabecalho: str, segredo: str, agora: float | None = None):
    """Valida `X-Pluggy-Signature: t=<unix>,v1=<hex>` (pode haver mais de um v1 na troca
    do segredo)."""
    partes: dict[str, list[str]] = {}
    for pedaco in (cabecalho or "").split(","):
        chave, _, valor = pedaco.strip().partition("=")
        if chave and valor:
            partes.setdefault(chave, []).append(valor)
    try:
        t = int(partes["t"][0])
    except (KeyError, ValueError):
        return False
    agora = time.time() if agora is None else agora
    if abs(agora - t) > TOLERANCIA_ASSINATURA:
        return False
    mensagem = f"{t}.".encode() + corpo
    esperado = hmac.new(segredo.encode(), mensagem, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(esperado, v1) for v1 in partes.get("v1", []))


def registrar_evento(payload: dict) -> bool:
    """Grava o `eventId`. False se já foi recebido (evento repetido)."""
    try:
        with transaction.atomic():
            EventoWebhook.objects.create(
                event_id=str(payload["eventId"])[:100],
                evento=str(payload.get("event", ""))[:60],
                item_id=str(payload.get("itemId") or "")[:64],
            )
    except IntegrityError:
        return False
    return True


@transaction.atomic
def processar_evento(payload: dict) -> str:
    """Decide o que fazer com o evento (só banco e fila, sem chamar a Pluggy). O que
    acontece com os dados de um usuário depende só da conexão dona do `itemId`."""
    evento = str(payload.get("event", ""))
    item_id = str(payload.get("itemId") or "")
    if not item_id:
        return "ignorado"
    if not registrar_evento(payload):
        return "duplicado"

    conexao = ConexaoPluggy.objects.filter(pluggy_item_id=item_id).first()
    client_user_id = str(payload.get("clientUserId") or "")
    if conexao is None:
        if evento in EVENTOS_DE_ITEM_NOVO and client_user_id:
            enfileirar_vinculo_por_webhook(item_id, client_user_id)
            return "vinculo enfileirado"
        return "item desconhecido"
    if client_user_id and client_user_id != str(conexao.usuario_id):
        # O item é de um usuário e o evento diz outro: não mexe em nada.
        logger.warning("Pluggy: webhook com clientUserId diferente do dono da conexão.")
        return "usuario divergente"

    if evento == "item/deleted":
        conexao.ativa = False
        conexao.status = "DELETED"
        conexao.ultimo_erro = "O item foi removido na Pluggy."
        conexao.save(update_fields=["ativa", "status", "ultimo_erro", "atualizado_em"])
        return "conexao desativada"
    if evento == "transactions/deleted":
        ids = [str(i) for i in payload.get("transactionIds") or [] if i]
        if ids:
            enfileirar_remocao_de_transacoes(conexao, ids)
        return "remocao enfileirada"
    if evento in EVENTOS_DE_SINCRONIZACAO:
        enfileirada = enfileirar_sincronizacao(conexao, SincronizacaoLog.Motivo.WEBHOOK)
        return "sincronizacao enfileirada" if enfileirada else "sincronizacao ja na fila"
    return "ignorado"
