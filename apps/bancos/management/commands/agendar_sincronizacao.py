from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.bancos.tarefas import agendar_sincronizacao_diaria


class Command(BaseCommand):
    help = "Cria ou corrige o agendamento diário da sincronização com a Pluggy (idempotente)."

    def handle(self, *args, **opcoes):
        agendamento, criado = agendar_sincronizacao_diaria()
        proxima = timezone.localtime(agendamento.next_run)
        acao = "criado" if criado else "atualizado"
        self.stdout.write(self.style.SUCCESS(f"Agendamento {acao}; próxima execução {proxima}."))
