"""Dashboard com bancos conectados: última sincronização e alertas."""

import datetime

import pytest
from django.utils import timezone

from apps.accounts.tests.factories import UsuarioFactory
from apps.bancos.models import SincronizacaoLog
from apps.bancos.tests.factories import ConexaoPluggyFactory

pytestmark = pytest.mark.django_db
RESUMO = "/api/v1/dashboard/resumo/"


def resumo(cliente):
    return cliente.get(RESUMO, {"mes": "2026-11"}).json()


def tipos(corpo):
    return {a["tipo"] for a in corpo["alertas"]}


def test_sem_banco(cliente_autenticado, hoje):
    corpo = resumo(cliente_autenticado)
    assert corpo["ultima_sincronizacao"] is None
    assert corpo["conexoes_bancarias"] == []


def test_ultima_sincronizacao_e_a_mais_antiga(cliente_autenticado, usuario, outro_usuario, hoje):
    antiga = timezone.now() - datetime.timedelta(days=2)
    ConexaoPluggyFactory(usuario=usuario, ultima_sincronizacao=antiga)
    ConexaoPluggyFactory(usuario=usuario, ultima_sincronizacao=timezone.now())
    ConexaoPluggyFactory(usuario=usuario, ultima_sincronizacao=None, ativa=False)
    ConexaoPluggyFactory(usuario=outro_usuario, ultima_sincronizacao=None)  # isolamento
    corpo = resumo(cliente_autenticado)
    assert len(corpo["conexoes_bancarias"]) == 2
    assert corpo["ultima_sincronizacao"].startswith(timezone.localtime(antiga).date().isoformat())


def test_alerta_de_conexao_com_problema_e_consentimento(cliente_autenticado, usuario, hoje):
    ConexaoPluggyFactory(usuario=usuario, status="LOGIN_ERROR", instituicao="Banco A")
    ConexaoPluggyFactory(
        usuario=usuario,
        instituicao="Banco B",
        # Relativo ao "hoje" fixo (20/11/2026), não ao relógio: com a data real, o
        # vencimento saía da janela do alerta a partir do fim de novembro.
        consentimento_expira_em=timezone.make_aware(
            datetime.datetime.combine(hoje + datetime.timedelta(days=3), datetime.time(12))
        ),
    )
    assert {"conexao_com_problema", "consentimento_vencendo"} <= tipos(resumo(cliente_autenticado))


def test_alerta_do_segredo_so_para_superusuario(api_client, cliente_autenticado, settings, hoje):
    settings.PLUGGY_CLIENT_SECRET_CRIADO_EM = hoje - datetime.timedelta(days=170)
    assert "pluggy_segredo_vencendo" not in tipos(resumo(cliente_autenticado))
    dono = UsuarioFactory(is_superuser=True, is_staff=True)
    api_client.force_authenticate(dono)
    alertas = resumo(api_client)["alertas"]
    alerta = next(a for a in alertas if a["tipo"] == "pluggy_segredo_vencendo")
    assert "10 dias" in alerta["mensagem"]


def test_sem_alerta_do_segredo_longe_do_vencimento(api_client, settings, hoje):
    settings.PLUGGY_CLIENT_SECRET_CRIADO_EM = hoje - datetime.timedelta(days=100)
    api_client.force_authenticate(UsuarioFactory(is_superuser=True, is_staff=True))
    assert not {"pluggy_segredo_vencendo", "pluggy_segredo_expirado"} & tipos(resumo(api_client))


def test_alerta_de_segredo_expirado(api_client, hoje):
    conexao = ConexaoPluggyFactory()
    agora = timezone.now()
    SincronizacaoLog.objects.create(
        conexao=conexao,
        motivo="agendada",
        iniciada_em=agora,
        finalizada_em=agora,
        resultado="erro",
        codigo_erro="CLIENT_SECRET_EXPIRED",
    )
    api_client.force_authenticate(UsuarioFactory(is_superuser=True, is_staff=True))
    assert "pluggy_segredo_expirado" in tipos(resumo(api_client))
