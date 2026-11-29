import pytest
from django.core.management import CommandError, call_command
from django_q.models import Schedule

from apps.bancos.models import ConexaoPluggy, SincronizacaoLog
from apps.bancos.tarefas import NOME_AGENDAMENTO

from .dados import ITEM_ID, item
from .factories import ConexaoPluggyFactory

pytestmark = pytest.mark.django_db


def test_vincular_item_pluggy(usuario, cliente_pluggy_fake, fila, capsys):
    usuario.pode_conectar_banco = True
    usuario.save()
    # Itens criados fora do app (aplicação demo) podem ter outro clientUserId.
    cliente_pluggy_fake.item = item(clientUserId="dashboard-demo")
    call_command("vincular_item_pluggy", usuario.email.upper(), ITEM_ID)
    conexao = ConexaoPluggy.objects.get()
    assert conexao.usuario == usuario
    assert fila == [("tarefa_sincronizar", str(conexao.pk), "vinculo")]
    assert "vinculado" in capsys.readouterr().out


def test_vincular_exige_permissao(usuario, cliente_pluggy_fake, fila):
    with pytest.raises(CommandError, match="pode_conectar_banco"):
        call_command("vincular_item_pluggy", usuario.email, ITEM_ID)
    assert not ConexaoPluggy.objects.exists()


def test_vincular_item_de_outro_usuario(usuario, outro_usuario, cliente_pluggy_fake, fila):
    usuario.pode_conectar_banco = True
    usuario.save()
    ConexaoPluggyFactory(usuario=outro_usuario, pluggy_item_id=ITEM_ID)
    with pytest.raises(CommandError, match="outra conta"):
        call_command("vincular_item_pluggy", usuario.email, ITEM_ID)


def test_vincular_usuario_inexistente(cliente_pluggy_fake):
    with pytest.raises(CommandError, match="não encontrado"):
        call_command("vincular_item_pluggy", "ninguem@x.com", ITEM_ID)


def test_sincronizar_pluggy(usuario, cliente_pluggy_fake, capsys):
    ConexaoPluggyFactory(usuario=usuario, pluggy_item_id=ITEM_ID)
    call_command("sincronizar_pluggy", "--email", usuario.email)
    assert SincronizacaoLog.objects.get().resultado == "sucesso"
    assert "criadas 9" in capsys.readouterr().out


def test_sincronizar_pluggy_sem_conexao():
    with pytest.raises(CommandError):
        call_command("sincronizar_pluggy")


def test_agendamento_diario_existe_e_comando_e_idempotente():
    # Criado pela migration 0002 do app bancos.
    assert Schedule.objects.filter(name=NOME_AGENDAMENTO).count() == 1
    call_command("agendar_sincronizacao")
    call_command("agendar_sincronizacao")
    agendamento = Schedule.objects.get(name=NOME_AGENDAMENTO)
    assert agendamento.func == "apps.bancos.tarefas.tarefa_sincronizacao_diaria"
    assert agendamento.schedule_type == Schedule.DAILY
