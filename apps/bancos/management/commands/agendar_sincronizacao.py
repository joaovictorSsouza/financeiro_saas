from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.backup.tarefas import agendar_backup_diario
from apps.bancos.tarefas import agendar_sincronizacao_diaria
from apps.financas.tarefas import agendar_preparo_diario


class Command(BaseCommand):
    help = (
        "Cria ou corrige os agendamentos diários (sincronização com a Pluggy, preparo dos "
        "meses e backup do banco). Idempotente."
    )

    def handle(self, *args, **opcoes):
        for nome, agendar in (
            ("Sincronização Pluggy", agendar_sincronizacao_diaria),
            ("Preparo dos meses", agendar_preparo_diario),
            ("Backup do banco", agendar_backup_diario),
        ):
            agendamento, criado = agendar()
            proxima = timezone.localtime(agendamento.next_run)
            acao = "criado" if criado else "atualizado"
            self.stdout.write(
                self.style.SUCCESS(f"{nome}: agendamento {acao}; próxima execução {proxima}.")
            )
