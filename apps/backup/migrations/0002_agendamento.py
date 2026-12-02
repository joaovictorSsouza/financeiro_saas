import datetime

from django.db import migrations
from django.utils import timezone

NOME = "backup-diario"


def proxima_execucao():
    agora = timezone.localtime(timezone.now())
    alvo = agora.replace(hour=3, minute=0, second=0, microsecond=0)
    return alvo if alvo > agora else alvo + datetime.timedelta(days=1)


def agendar(apps, schema_editor):
    """Backup diário às 3h (São Paulo), antes da sincronização da Pluggy (4h). O mesmo
    agendamento é recriado por `manage.py agendar_sincronizacao`."""
    Schedule = apps.get_model("django_q", "Schedule")
    if not Schedule.objects.filter(name=NOME).exists():
        Schedule.objects.create(
            name=NOME,
            func="apps.backup.tarefas.tarefa_backup_diario",
            schedule_type="D",
            repeats=-1,
            next_run=proxima_execucao(),
        )


def desfazer(apps, schema_editor):
    apps.get_model("django_q", "Schedule").objects.filter(name=NOME).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("backup", "0001_initial"),
        ("django_q", "0019_alter_task_options_alter_ormq_key_alter_ormq_lock_and_more"),
    ]

    operations = [migrations.RunPython(agendar, desfazer)]
