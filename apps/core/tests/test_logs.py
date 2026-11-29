import logging

from apps.core.logs import MascararSegredos, mascarar


def test_mascara_o_segredo_do_webhook():
    texto = 'POST /api/v1/bancos/webhook/abc_DEF-123/ HTTP/1.1" 401'
    assert mascarar(texto) == 'POST /api/v1/bancos/webhook/***/ HTTP/1.1" 401'
    assert mascarar("/api/v1/bancos/conexoes/") == "/api/v1/bancos/conexoes/"


def test_filtro_no_formato_do_access_log_do_gunicorn():
    # O gunicorn loga com args em dict (atoms do access_log_format).
    registro = logging.LogRecord(
        "gunicorn.access",
        logging.INFO,
        "",
        0,
        '%(h)s "%(r)s" %(s)s',
        ({"h": "1.2.3.4", "r": "POST /api/v1/bancos/webhook/segredo/ HTTP/1.1", "s": "200"},),
        None,
    )
    assert MascararSegredos().filter(registro)
    assert "segredo" not in registro.getMessage()
    assert "/bancos/webhook/***/" in registro.getMessage()


def test_filtro_tira_o_request_do_django_request():
    registro = logging.LogRecord("django.request", logging.WARNING, "", 0, "Unauthorized", (), None)
    registro.request = object()
    MascararSegredos().filter(registro)
    assert registro.request is None
