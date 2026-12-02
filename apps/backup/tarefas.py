"""Backup diário no worker (django-q2): às 3h, antes da sincronização da Pluggy (4h)."""

import datetime

from django.utils import timezone

NOME_AGENDAMENTO = "backup-diario"
HORA_AGENDAMENTO = datetime.time(3, 0)  # São Paulo


def tarefa_backup_diario() -> str:
    from .services import BackupDesligado, fazer_backup

    try:
        execucao = fazer_backup()
    except BackupDesligado:
        return "desligado"  # já avisou no log; não é falha da tarefa
    return execucao.chave


def proxima_execucao(agora: datetime.datetime | None = None) -> datetime.datetime:
    agora = timezone.localtime(agora or timezone.now())
    alvo = agora.replace(
        hour=HORA_AGENDAMENTO.hour, minute=HORA_AGENDAMENTO.minute, second=0, microsecond=0
    )
    return alvo if alvo > agora else alvo + datetime.timedelta(days=1)


def agendar_backup_diario() -> tuple[object, bool]:
    """Cria (ou corrige) o agendamento diário. Idempotente."""
    from django_q.models import Schedule

    return Schedule.objects.update_or_create(
        name=NOME_AGENDAMENTO,
        defaults={
            "func": "apps.backup.tarefas.tarefa_backup_diario",
            "schedule_type": Schedule.DAILY,
            "repeats": -1,
            "next_run": proxima_execucao(),
        },
    )
