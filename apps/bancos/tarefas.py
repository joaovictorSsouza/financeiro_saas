"""Tarefas em segundo plano (django-q2, broker no Postgres) e o agendamento diário.

O worker roda `python manage.py qcluster` (serviço separado no Easypanel, mesma imagem).
As funções `tarefa_*` são executadas pelo worker; quem enfileira usa `enfileirar_*`, que
só publica depois do commit (o worker nunca lê uma conexão que ainda não foi gravada).
"""

import datetime
import logging

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django_q.tasks import async_task

from .models import ConexaoPluggy, EventoWebhook, SincronizacaoLog

logger = logging.getLogger(__name__)

# Uma sincronização pedida há menos que isto ainda está na fila: não enfileira de novo.
JANELA_FILA = datetime.timedelta(minutes=30)
RETENCAO_EVENTOS = datetime.timedelta(days=30)
NOME_AGENDAMENTO = "pluggy-sincronizacao-diaria"
HORA_AGENDAMENTO = datetime.time(4, 0)  # madrugada, no fuso de São Paulo


def _publicar(funcao: str, *args, **kwargs) -> None:
    transaction.on_commit(lambda: async_task(funcao, *args, group="pluggy", **kwargs))


def enfileirar_sincronizacao(conexao: ConexaoPluggy, motivo: str) -> bool:
    """Enfileira a sincronização, a não ser que uma já esteja na fila (eventos repetidos do
    webhook viram uma só). Retorna se enfileirou."""
    agora = timezone.now()
    livre = Q(sincronizacao_solicitada_em__isnull=True) | Q(
        sincronizacao_solicitada_em__lt=agora - JANELA_FILA
    )
    marcada = ConexaoPluggy.objects.filter(livre, pk=conexao.pk, ativa=True).update(
        sincronizacao_solicitada_em=agora
    )
    if not marcada:
        return False
    _publicar("apps.bancos.tarefas.tarefa_sincronizar", str(conexao.pk), motivo)
    return True


def enfileirar_remocao_de_transacoes(conexao: ConexaoPluggy, ids: list[str]) -> None:
    _publicar("apps.bancos.tarefas.tarefa_remover_transacoes", str(conexao.pk), list(ids))


def enfileirar_vinculo_por_webhook(item_id: str, client_user_id: str) -> None:
    _publicar("apps.bancos.tarefas.tarefa_vincular_por_webhook", item_id, client_user_id)


# --- Executadas pelo worker ----------------------------------------------------------


def tarefa_sincronizar(conexao_id: str, motivo: str) -> str:
    from .services.sincronizar import SincronizacaoEmAndamento, sincronizar_conexao

    conexao = ConexaoPluggy.objects.filter(pk=conexao_id, ativa=True).first()
    if conexao is None:
        return "conexao inexistente ou inativa"
    try:
        log = sincronizar_conexao(conexao, motivo=motivo)
    except SincronizacaoEmAndamento:
        # Outra tarefa está sincronizando; ela já vai trazer os dados novos.
        ConexaoPluggy.objects.filter(pk=conexao_id).update(sincronizacao_solicitada_em=None)
        return "em andamento"
    return log.resultado


def tarefa_remover_transacoes(conexao_id: str, ids: list[str]) -> dict:
    from .services.sincronizar import remover_transacoes

    conexao = ConexaoPluggy.objects.filter(pk=conexao_id).first()
    if conexao is None:
        return {}
    return remover_transacoes(conexao, ids)


def tarefa_vincular_por_webhook(item_id: str, client_user_id: str) -> str:
    """Item criado pelo Pluggy Connect sem o frontend ter chamado `conexoes/` (o
    `onSuccess` nem sempre é chamado). O `clientUserId` foi gravado por nós no connect
    token, então identifica o usuário."""
    from apps.accounts.models import Usuario

    from .services.conexoes import (
        ItemDeOutroUsuario,
        ItemInvalido,
        SemPermissaoBanco,
        vincular_item,
    )

    usuario = Usuario.objects.filter(pk=client_user_id, is_active=True).first()
    if usuario is None:
        return "usuario desconhecido"
    try:
        _, criada = vincular_item(usuario, item_id)
    except (ItemDeOutroUsuario, ItemInvalido, SemPermissaoBanco) as erro:
        logger.warning("Pluggy: item do webhook não vinculado (%s).", type(erro).__name__)
        return type(erro).__name__
    return "vinculado" if criada else "ja vinculado"


def tarefa_sincronizacao_diaria() -> int:
    """Agendada para a madrugada: enfileira todas as conexões ativas, avisa do vencimento
    do client_secret e limpa eventos de webhook antigos. Retorna quantas enfileirou."""
    from .services.segredo import segredo_vence_em_breve

    ativas = ConexaoPluggy.objects.filter(ativa=True).order_by("criado_em")
    # Sem conexão ativa (a Pluggy está desligada no produto), o aviso do segredo é ruído.
    situacao = segredo_vence_em_breve(timezone.localdate()) if ativas.exists() else None
    if situacao:
        vencimento, dias = situacao
        logger.warning(
            "Pluggy: o client_secret vence em %s (%s dias). Gere outro no Dashboard.",
            vencimento.isoformat(),
            dias,
        )
    EventoWebhook.objects.filter(criado_em__lt=timezone.now() - RETENCAO_EVENTOS).delete()
    total = 0
    for conexao in ativas:
        with transaction.atomic():
            total += enfileirar_sincronizacao(conexao, SincronizacaoLog.Motivo.AGENDADA)
    logger.info("Pluggy: %s conexões enfileiradas pela rotina diária.", total)
    return total


# --- Agendamento ---------------------------------------------------------------------


def proxima_execucao(agora: datetime.datetime | None = None) -> datetime.datetime:
    agora = timezone.localtime(agora or timezone.now())
    alvo = agora.replace(
        hour=HORA_AGENDAMENTO.hour, minute=HORA_AGENDAMENTO.minute, second=0, microsecond=0
    )
    if alvo <= agora:
        alvo += datetime.timedelta(days=1)
    return alvo


def agendar_sincronizacao_diaria() -> tuple[object, bool]:
    """Cria (ou corrige) o agendamento diário. Idempotente."""
    from django_q.models import Schedule

    return Schedule.objects.update_or_create(
        name=NOME_AGENDAMENTO,
        defaults={
            "func": "apps.bancos.tarefas.tarefa_sincronizacao_diaria",
            "schedule_type": Schedule.DAILY,
            "repeats": -1,
            "next_run": proxima_execucao(),
        },
    )
