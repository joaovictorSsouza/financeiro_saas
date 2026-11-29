"""Vencimento do client_secret da Pluggy (vale 180 dias a partir da criação)."""

import datetime

from django.conf import settings

from ..models import SincronizacaoLog
from ..pluggy import SegredoExpirado

VALIDADE = datetime.timedelta(days=180)
AVISO_ANTES = datetime.timedelta(days=15)


def vencimento_do_segredo() -> datetime.date | None:
    criado = settings.PLUGGY_CLIENT_SECRET_CRIADO_EM
    return criado + VALIDADE if criado else None


def segredo_vence_em_breve(hoje: datetime.date) -> tuple[datetime.date, int] | None:
    """(data de vencimento, dias que faltam) a partir de 15 dias antes; senão None."""
    vencimento = vencimento_do_segredo()
    if vencimento is None or hoje < vencimento - AVISO_ANTES:
        return None
    return vencimento, (vencimento - hoje).days


def segredo_expirado_detectado() -> bool:
    """A última sincronização (de qualquer conexão) recebeu 401 CLIENT_SECRET_EXPIRED."""
    ultima = SincronizacaoLog.objects.order_by("-iniciada_em").only("codigo_erro").first()
    return bool(ultima and ultima.codigo_erro == SegredoExpirado.codigo)


def alertas_do_segredo(hoje: datetime.date) -> list[dict]:
    """Alertas para o dashboard (só superusuários)."""
    if segredo_expirado_detectado():
        return [
            {
                "tipo": "pluggy_segredo_expirado",
                "mensagem": (
                    "O client_secret da Pluggy venceu e a sincronização com os bancos parou. "
                    "Gere um novo no Dashboard da Pluggy e atualize PLUGGY_CLIENT_SECRET e "
                    "PLUGGY_CLIENT_SECRET_CRIADO_EM no Easypanel."
                ),
                "transacao": None,
            }
        ]
    situacao = segredo_vence_em_breve(hoje)
    if situacao is None:
        return []
    vencimento, dias = situacao
    if dias < 0:
        quando = f"venceu em {vencimento:%d/%m/%Y}"
    elif dias == 0:
        quando = f"vence hoje ({vencimento:%d/%m/%Y})"
    else:
        quando = f"vence em {dias} dias ({vencimento:%d/%m/%Y})"
    return [
        {
            "tipo": "pluggy_segredo_vencendo",
            "mensagem": (
                f"O client_secret da Pluggy {quando}. Gere um "
                "novo no Dashboard da Pluggy e atualize PLUGGY_CLIENT_SECRET e "
                "PLUGGY_CLIENT_SECRET_CRIADO_EM no Easypanel."
            ),
            "transacao": None,
        }
    ]
