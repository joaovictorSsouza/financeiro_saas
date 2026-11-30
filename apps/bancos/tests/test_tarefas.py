import datetime

import pytest
from django.utils import timezone

from apps.bancos import tarefas
from apps.bancos.models import ConexaoPluggy, EventoWebhook, SincronizacaoLog

from .dados import ITEM_ID
from .factories import ConexaoPluggyFactory

pytestmark = pytest.mark.django_db


def test_publica_so_depois_do_commit(monkeypatch, django_capture_on_commit_callbacks):
    publicadas = []
    monkeypatch.setattr(tarefas, "async_task", lambda f, *a, **k: publicadas.append((f, a)))
    conexao = ConexaoPluggyFactory()
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        assert tarefas.enfileirar_sincronizacao(conexao, "manual")
        assert publicadas == []
    assert len(callbacks) == 1
    callbacks[0]()
    assert publicadas == [("apps.bancos.tarefas.tarefa_sincronizar", (str(conexao.pk), "manual"))]


def test_nao_enfileira_duas_vezes(fila):
    conexao = ConexaoPluggyFactory()
    assert tarefas.enfileirar_sincronizacao(conexao, "webhook")
    assert not tarefas.enfileirar_sincronizacao(conexao, "webhook")
    ConexaoPluggy.objects.update(
        sincronizacao_solicitada_em=timezone.now() - datetime.timedelta(minutes=31)
    )
    assert tarefas.enfileirar_sincronizacao(conexao, "webhook")
    assert len(fila) == 2


def test_nao_enfileira_conexao_inativa(fila):
    assert not tarefas.enfileirar_sincronizacao(ConexaoPluggyFactory(ativa=False), "manual")


def test_tarefa_sincronizar(cliente_pluggy_fake, usuario):
    conexao = ConexaoPluggyFactory(usuario=usuario, pluggy_item_id=ITEM_ID)
    ConexaoPluggy.objects.update(sincronizacao_solicitada_em=timezone.now())
    assert tarefas.tarefa_sincronizar(str(conexao.pk), "webhook") == "sucesso"
    conexao.refresh_from_db()
    assert conexao.sincronizacao_solicitada_em is None
    assert SincronizacaoLog.objects.get().motivo == "webhook"


def test_tarefa_sincronizar_em_andamento(cliente_pluggy_fake):
    conexao = ConexaoPluggyFactory(sincronizando_desde=timezone.now())
    assert tarefas.tarefa_sincronizar(str(conexao.pk), "webhook") == "em andamento"


def test_vinculo_por_webhook(cliente_pluggy_fake, usuario, fila):
    usuario.pode_conectar_banco = True
    usuario.save()
    assert tarefas.tarefa_vincular_por_webhook(ITEM_ID, str(usuario.pk)) == "vinculado"
    assert ConexaoPluggy.objects.get().usuario == usuario


def test_vinculo_por_webhook_sem_permissao(cliente_pluggy_fake, usuario, fila):
    assert tarefas.tarefa_vincular_por_webhook(ITEM_ID, str(usuario.pk)) == "SemPermissaoBanco"
    assert not ConexaoPluggy.objects.exists()


def test_rotina_diaria(fila, settings, caplog, monkeypatch):
    ConexaoPluggyFactory()
    ConexaoPluggyFactory()
    ConexaoPluggyFactory(ativa=False)
    velho = EventoWebhook.objects.create(event_id="velho", evento="item/updated")
    EventoWebhook.objects.filter(pk=velho.pk).update(
        criado_em=timezone.now() - datetime.timedelta(days=40)
    )
    EventoWebhook.objects.create(event_id="novo", evento="item/updated")
    settings.PLUGGY_CLIENT_SECRET_CRIADO_EM = timezone.localdate() - datetime.timedelta(days=170)
    assert tarefas.tarefa_sincronizacao_diaria() == 2
    assert [f[2] for f in fila] == ["agendada", "agendada"]
    assert list(EventoWebhook.objects.values_list("event_id", flat=True)) == ["novo"]
    assert "client_secret vence" in caplog.text


def test_proxima_execucao_de_madrugada():
    fuso = timezone.get_current_timezone()
    tarde = datetime.datetime(2026, 11, 20, 15, 0, tzinfo=fuso)
    cedo = datetime.datetime(2026, 11, 20, 2, 0, tzinfo=fuso)
    assert tarefas.proxima_execucao(tarde) == datetime.datetime(2026, 11, 21, 4, 0, tzinfo=fuso)
    assert tarefas.proxima_execucao(cedo) == datetime.datetime(2026, 11, 20, 4, 0, tzinfo=fuso)


def test_rotina_diaria_so_com_conexoes_inativas_nao_enfileira_nem_avisa(fila, settings, caplog):
    """Pluggy desligada no produto: conexões com ativa=False nunca entram na rotina e o log
    fica sem aviso nem erro (nem o do client_secret, que só importa com conexão ativa)."""
    ConexaoPluggyFactory(ativa=False)
    ConexaoPluggyFactory(ativa=False)
    settings.PLUGGY_CLIENT_SECRET_CRIADO_EM = timezone.localdate() - datetime.timedelta(days=200)
    caplog.set_level("INFO")
    assert tarefas.tarefa_sincronizacao_diaria() == 0
    assert fila == []
    assert not [r for r in caplog.records if r.levelno >= 30]  # WARNING ou acima


def test_tarefa_sincronizar_conexao_inativa_nao_sincroniza_nem_loga_erro(
    cliente_pluggy_fake, caplog
):
    conexao = ConexaoPluggyFactory(ativa=False)
    caplog.set_level("INFO")
    assert tarefas.tarefa_sincronizar(str(conexao.pk), "agendada") == (
        "conexao inexistente ou inativa"
    )
    assert not SincronizacaoLog.objects.exists()
    assert not [r for r in caplog.records if r.levelno >= 30]
