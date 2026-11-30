"""Rotina diária do domínio financeiro (django-q2, mesmo worker da Pluggy)."""

import datetime
import logging

from django.utils import timezone

from .datas import primeiro_dia, somar_meses

logger = logging.getLogger(__name__)

NOME_AGENDAMENTO = "financas-preparo-diario"
HORA_AGENDAMENTO = datetime.time(3, 0)  # madrugada, no fuso de São Paulo


# O dashboard projeta o mês atual e os 3 seguintes.
MESES_PREPARADOS = 4


def tarefa_preparo_diario() -> int:
    """Prepara (gera ocorrências e casa) o mês atual e os 3 seguintes de cada usuário ativo
    (os da projeção do dashboard), para a primeira leitura do dia não pagar por isso.
    Retorna quantos meses preparou."""
    from apps.accounts.models import Usuario

    from .services.casamento import preparar_meses

    mes = primeiro_dia(timezone.localdate())
    total = 0
    for usuario_id in Usuario.objects.filter(is_active=True).values_list("pk", flat=True):
        total += preparar_meses(usuario_id, [somar_meses(mes, i) for i in range(MESES_PREPARADOS)])
    logger.info("Financas: %s meses preparados pela rotina diária.", total)
    return total


def proxima_execucao(agora: datetime.datetime | None = None) -> datetime.datetime:
    agora = timezone.localtime(agora or timezone.now())
    alvo = agora.replace(
        hour=HORA_AGENDAMENTO.hour, minute=HORA_AGENDAMENTO.minute, second=0, microsecond=0
    )
    if alvo <= agora:
        alvo += datetime.timedelta(days=1)
    return alvo


def agendar_preparo_diario() -> tuple[object, bool]:
    """Cria (ou corrige) o agendamento diário. Idempotente."""
    from django_q.models import Schedule

    return Schedule.objects.update_or_create(
        name=NOME_AGENDAMENTO,
        defaults={
            "func": "apps.financas.tarefas.tarefa_preparo_diario",
            "schedule_type": Schedule.DAILY,
            "repeats": -1,
            "next_run": proxima_execucao(),
        },
    )
