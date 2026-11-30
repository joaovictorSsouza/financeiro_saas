import datetime

import pytest

from apps.accounts.tests.factories import UsuarioFactory
from apps.financas.models import MesPreparado, Ocorrencia
from apps.financas.tarefas import agendar_preparo_diario, tarefa_preparo_diario

from .factories import RecorrenciaFactory

pytestmark = pytest.mark.django_db


def test_preparo_diario_prepara_mes_atual_e_os_3_seguintes_de_cada_usuario(hoje):
    usuarios = [UsuarioFactory(), UsuarioFactory()]
    inativo = UsuarioFactory(is_active=False)
    for u in [*usuarios, inativo]:
        RecorrenciaFactory(usuario=u, inicio=datetime.date(2026, 1, 1))

    assert tarefa_preparo_diario() == 8
    meses = {datetime.date(2026, 11, 1), datetime.date(2026, 12, 1)}
    meses |= {datetime.date(2027, 1, 1), datetime.date(2027, 2, 1)}
    for u in usuarios:
        assert (
            set(MesPreparado.objects.filter(usuario=u).values_list("mes_referencia", flat=True))
            == meses
        )
        assert Ocorrencia.objects.filter(usuario=u).count() == 4
    assert not MesPreparado.objects.filter(usuario=inativo).exists()
    assert tarefa_preparo_diario() == 0  # idempotente


def test_agendamento_idempotente():
    from django_q.models import Schedule

    agendar_preparo_diario()
    agendar_preparo_diario()
    [agendamento] = Schedule.objects.filter(name="financas-preparo-diario")
    assert agendamento.func == "apps.financas.tarefas.tarefa_preparo_diario"
