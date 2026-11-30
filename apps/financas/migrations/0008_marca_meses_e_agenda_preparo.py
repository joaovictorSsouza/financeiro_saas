import datetime
import uuid

from django.db import migrations
from django.utils import timezone

NOME = "financas-preparo-diario"


def proxima_execucao():
    agora = timezone.localtime(timezone.now())
    alvo = agora.replace(hour=3, minute=0, second=0, microsecond=0)
    return alvo if alvo > agora else alvo + datetime.timedelta(days=1)


def marcar_e_agendar(apps, schema_editor):
    """Meses que já têm ocorrências contam como preparados (já foram gerados e casados), e
    a rotina diária (3h, São Paulo) prepara o mês atual e o seguinte de cada usuário. O
    mesmo agendamento é recriado por `manage.py agendar_sincronizacao`."""
    Ocorrencia = apps.get_model("financas", "Ocorrencia")
    MesPreparado = apps.get_model("financas", "MesPreparado")
    agora = timezone.now()
    pares = Ocorrencia.objects.values_list("usuario_id", "mes_referencia").distinct()
    MesPreparado.objects.bulk_create(
        [
            MesPreparado(
                id=uuid.uuid4(),
                usuario_id=usuario,
                mes_referencia=mes,
                criado_em=agora,
                atualizado_em=agora,
            )
            for usuario, mes in pares
        ],
        ignore_conflicts=True,
    )
    Schedule = apps.get_model("django_q", "Schedule")
    if not Schedule.objects.filter(name=NOME).exists():
        Schedule.objects.create(
            name=NOME,
            func="apps.financas.tarefas.tarefa_preparo_diario",
            schedule_type="D",
            repeats=-1,
            next_run=proxima_execucao(),
        )


def desfazer(apps, schema_editor):
    apps.get_model("django_q", "Schedule").objects.filter(name=NOME).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("financas", "0007_mes_preparado"),
        ("django_q", "0019_alter_task_options_alter_ormq_key_alter_ormq_lock_and_more"),
    ]

    operations = [migrations.RunPython(marcar_e_agendar, desfazer)]
