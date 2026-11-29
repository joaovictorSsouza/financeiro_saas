"""Campos ligados à integração com o banco: status, removida na origem e ignorada manual."""

import pytest

from apps.financas.services.transacoes import atualizar_transacao
from apps.financas.tests.factories import ContaFinanceiraFactory, TransacaoFactory

pytestmark = pytest.mark.django_db
URL = "/api/v1/transacoes/"


def test_serializer_expoe_status_e_removida(cliente_autenticado, usuario):
    t = TransacaoFactory(usuario=usuario, status="pendente")
    corpo = cliente_autenticado.get(f"{URL}{t.pk}/").json()
    assert corpo["status"] == "pendente"
    assert corpo["removida_na_origem_em"] is None
    assert corpo["ignorada_definida_manualmente"] is False


def test_status_nao_e_editavel(cliente_autenticado, usuario):
    t = TransacaoFactory(usuario=usuario)
    cliente_autenticado.patch(f"{URL}{t.pk}/", {"status": "pendente"})
    t.refresh_from_db()
    assert t.status == "postada"


def test_editar_ignorada_marca_como_escolha_do_usuario(cliente_autenticado, usuario):
    t = TransacaoFactory(usuario=usuario)
    resposta = cliente_autenticado.patch(f"{URL}{t.pk}/", {"ignorada": True})
    assert resposta.json()["ignorada_definida_manualmente"] is True


def test_sincronizacao_nao_marca_como_escolha_do_usuario(usuario):
    t = TransacaoFactory(usuario=usuario)
    atualizar_transacao(t, pelo_usuario=False, ignorada=True)
    assert t.ignorada and not t.ignorada_definida_manualmente


def test_pendentes_entram_nas_somas_do_dashboard(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario)
    TransacaoFactory(usuario=usuario, conta=conta, data=hoje, valor_centavos=1_000)
    TransacaoFactory(usuario=usuario, conta=conta, data=hoje, valor_centavos=500, status="pendente")
    corpo = cliente_autenticado.get("/api/v1/dashboard/resumo/", {"mes": "2026-11"}).json()
    assert corpo["despesas_mes"] == 1_500


def test_intervencao_do_usuario(usuario):
    assert not TransacaoFactory(usuario=usuario).tem_intervencao_do_usuario
    assert TransacaoFactory(usuario=usuario, observacao="x").tem_intervencao_do_usuario
    assert TransacaoFactory(
        usuario=usuario, categoria_definida_manualmente=True
    ).tem_intervencao_do_usuario
