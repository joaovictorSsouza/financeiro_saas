import datetime

from django.db import migrations
from django.utils import timezone

NOME = "pluggy-sincronizacao-diaria"


def proxima_execucao():
    agora = timezone.localtime(timezone.now())
    alvo = agora.replace(hour=4, minute=0, second=0, microsecond=0)
    return alvo if alvo > agora else alvo + datetime.timedelta(days=1)


def agendar(apps, schema_editor):
    """Sincronização diária às 4h (São Paulo) de todas as conexões ativas. O mesmo que
    `manage.py agendar_sincronizacao`, aplicado no deploy pelo migrate."""
    Schedule = apps.get_model("django_q", "Schedule")
    if Schedule.objects.filter(name=NOME).exists():
        return
    Schedule.objects.create(
        name=NOME,
        func="apps.bancos.tarefas.tarefa_sincronizacao_diaria",
        schedule_type="D",
        repeats=-1,
        next_run=proxima_execucao(),
    )


def desagendar(apps, schema_editor):
    apps.get_model("django_q", "Schedule").objects.filter(name=NOME).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("bancos", "0001_initial"),
        ("django_q", "0019_alter_task_options_alter_ormq_key_alter_ormq_lock_and_more"),
    ]

    operations = [migrations.RunPython(agendar, desagendar)]
