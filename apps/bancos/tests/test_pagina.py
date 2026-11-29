import json

import pytest

from apps.accounts.tests.factories import UsuarioFactory
from apps.bancos.models import ConexaoPluggy

from .dados import ITEM_ID

pytestmark = pytest.mark.django_db
URL = "/bancos/conectar/"


@pytest.fixture
def superusuario():
    return UsuarioFactory(is_superuser=True, is_staff=True, pode_conectar_banco=True)


def test_exige_login(client):
    resposta = client.get(URL)
    assert resposta.status_code == 302
    assert "/admin/login/" in resposta["Location"]


def test_usuario_comum_fora_do_debug_403(client, usuario):
    usuario.pode_conectar_banco = True
    usuario.save()
    client.force_login(usuario)
    assert client.get(URL).status_code == 403


def test_debug_libera_usuario_com_permissao(client, usuario, settings):
    settings.DEBUG = True
    usuario.pode_conectar_banco = True
    usuario.save()
    client.force_login(usuario)
    assert client.get(URL).status_code == 200


def test_superusuario_sem_permissao_de_banco_403(client, superusuario):
    superusuario.pode_conectar_banco = False
    superusuario.save()
    client.force_login(superusuario)
    assert client.get(URL).status_code == 403


def test_pagina_carrega_widget_fixado(client, superusuario):
    client.force_login(superusuario)
    html = client.get(URL).content.decode()
    assert "https://cdn.pluggy.ai/pluggy-connect/v2.11.0/pluggy-connect.js" in html
    assert "client-secret-de-teste" not in html


def test_fluxo_de_ponta_a_ponta(superusuario, cliente_pluggy_fake, fila):
    from django.test import Client

    client = Client(enforce_csrf_checks=True)
    client.force_login(superusuario)
    client.get(URL)
    csrf = client.cookies["csrftoken"].value
    token = client.post("/bancos/conectar/token/", HTTP_X_CSRFTOKEN=csrf)
    assert token.json() == {"connect_token": "connect-token-fake"}
    resposta = client.post(
        "/bancos/conectar/vincular/",
        data=json.dumps({"item_id": ITEM_ID}),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf,
    )
    assert resposta.status_code == 201
    assert ConexaoPluggy.objects.get().usuario == superusuario


def test_endpoints_da_pagina_exigem_csrf(superusuario, cliente_pluggy_fake):
    from django.test import Client

    client = Client(enforce_csrf_checks=True)
    client.force_login(superusuario)
    assert client.post("/bancos/conectar/token/").status_code == 403
