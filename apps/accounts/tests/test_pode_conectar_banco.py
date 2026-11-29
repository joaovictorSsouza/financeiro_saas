import importlib

import pytest
from django.apps import apps as apps_global

from apps.accounts.models import Usuario
from apps.accounts.tests.factories import UsuarioFactory

pytestmark = pytest.mark.django_db


def test_padrao_e_falso_para_usuario_comum():
    assert Usuario.objects.create_user("a@x.com", "senha-forte-123").pode_conectar_banco is False


def test_superusuario_ja_nasce_liberado():
    assert Usuario.objects.create_superuser("b@x.com", "senha-forte-123").pode_conectar_banco


def test_migracao_libera_superusuarios_existentes():
    migracao = importlib.import_module("apps.accounts.migrations.0003_usuario_pode_conectar_banco")
    dono = UsuarioFactory(is_superuser=True, pode_conectar_banco=False)
    comum = UsuarioFactory(pode_conectar_banco=False)
    migracao.liberar_superusuarios(apps_global, None)
    dono.refresh_from_db()
    comum.refresh_from_db()
    assert (dono.pode_conectar_banco, comum.pode_conectar_banco) == (True, False)


def test_campo_nao_e_editavel_pelo_proprio_usuario(cliente_autenticado, usuario):
    resposta = cliente_autenticado.patch("/api/v1/me/", {"pode_conectar_banco": True})
    assert resposta.status_code == 200
    usuario.refresh_from_db()
    assert usuario.pode_conectar_banco is False
