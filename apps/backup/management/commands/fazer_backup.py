from django.core.management.base import BaseCommand, CommandError

from apps.backup.models import ExecucaoBackup
from apps.backup.services import BackupDesligado, BackupInvalido, fazer_backup


class Command(BaseCommand):
    help = "Faz o backup do banco agora (dump criptografado com age, enviado ao bucket S3)."

    def handle(self, *args, **opcoes):
        try:
            execucao = fazer_backup(ExecucaoBackup.Origem.MANUAL)
        except (BackupDesligado, BackupInvalido) as erro:
            raise CommandError(str(erro)) from erro
        except Exception as erro:
            ultima = ExecucaoBackup.objects.order_by("-criado_em").first()
            raise CommandError(f"O backup falhou: {ultima.erro if ultima else erro}") from erro
        megas = (execucao.tamanho_bytes or 0) / 1024 / 1024
        self.stdout.write(
            self.style.SUCCESS(
                f"Backup enviado: {execucao.chave} ({megas:.2f} MB). "
                f"Backups antigos apagados pela retenção: {execucao.apagados}."
            )
        )
