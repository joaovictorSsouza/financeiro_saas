from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.backup import retencao
from apps.backup.armazenamento import Armazenamento
from apps.backup.models import ExecucaoBackup
from apps.backup.services import BackupDesligado, BackupInvalido, configuracao


class Command(BaseCommand):
    help = "Lista os backups no bucket (data, tamanho, se fica como mensal) e a última execução."

    def handle(self, *args, **opcoes):
        try:
            config = configuracao()
        except (BackupDesligado, BackupInvalido) as erro:
            raise CommandError(str(erro)) from erro
        self.listar(Armazenamento(config.s3))

    def listar(self, armazenamento: Armazenamento) -> None:
        dumps = [
            o
            for o in armazenamento.listar(retencao.PREFIXO)
            if o.chave.endswith(retencao.SUFIXO_DUMP) and retencao.momento_da_chave(o.chave)
        ]
        momentos = {retencao.momento_da_chave(o.chave) for o in dumps}
        _, mensais = retencao.momentos_mantidos(momentos, timezone.now())
        dumps.sort(key=lambda o: o.chave, reverse=True)
        for o in dumps:
            momento = retencao.momento_da_chave(o.chave)
            local = timezone.localtime(momento).strftime("%d/%m/%Y %H:%M")
            marca = "  (mensal)" if momento in mensais else ""
            self.stdout.write(f"{local}  {o.tamanho / 1024 / 1024:8.2f} MB  {o.chave}{marca}")
        self.stdout.write(f"{len(dumps)} backup(s) no bucket.")
        ultima = ExecucaoBackup.objects.order_by("-criado_em").first()
        if ultima:
            estado = "ok" if ultima.sucesso else f"falhou: {ultima.erro}"
            quando = timezone.localtime(ultima.criado_em).strftime("%d/%m/%Y %H:%M")
            self.stdout.write(f"Última execução: {quando} ({estado}).")
