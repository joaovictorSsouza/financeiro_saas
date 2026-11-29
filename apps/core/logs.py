"""Filtros de logging."""

import logging
import re

# O segredo do webhook da Pluggy vai no path (/api/v1/bancos/webhook/<segredo>/). O gunicorn
# (access log) e o django.request (4xx/5xx) logam o path: o segredo é trocado por "***".
_WEBHOOK = re.compile(r"(/bancos/webhook/)[^/\s?\"']+")


def mascarar(texto: str) -> str:
    return _WEBHOOK.sub(r"\1***", texto)


class MascararSegredos(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            mensagem = record.getMessage()
        except Exception:  # nunca derrubar o log por causa do filtro
            return True
        mascarada = mascarar(mensagem)
        if mascarada != mensagem:
            record.msg = mascarada
            record.args = None
        # O django.request guarda o request no record; o formatter JSON pode serializá-lo.
        if hasattr(record, "request"):
            record.request = None
        return True
