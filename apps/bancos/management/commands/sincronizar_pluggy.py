from django.core.management.base import BaseCommand, CommandError

from apps.accounts.managers import normalizar_email
from apps.bancos.models import ConexaoPluggy, SincronizacaoLog
from apps.bancos.services.sincronizar import SincronizacaoEmAndamento, sincronizar_conexao


class Command(BaseCommand):
    help = "Sincroniza agora (sem a fila) as conexões ativas, de um usuário ou de um item."

    def add_arguments(self, parser):
        parser.add_argument("--email", default="", help="Só as conexões deste usuário.")
        parser.add_argument("--item", default="", help="Só a conexão deste item da Pluggy.")

    def handle(self, *args, email, item, **opcoes):
        conexoes = ConexaoPluggy.objects.filter(ativa=True).select_related("usuario")
        if email:
            conexoes = conexoes.filter(usuario__email=normalizar_email(email))
        if item:
            conexoes = conexoes.filter(pluggy_item_id=item)
        if not conexoes.exists():
            raise CommandError("Nenhuma conexão ativa encontrada.")
        for conexao in conexoes:
            try:
                log = sincronizar_conexao(conexao, motivo=SincronizacaoLog.Motivo.MANUAL)
            except SincronizacaoEmAndamento:
                self.stdout.write(self.style.WARNING(f"{conexao}: já está sincronizando."))
                continue
            estilo = self.style.SUCCESS if log.resultado == "sucesso" else self.style.WARNING
            self.stdout.write(
                estilo(
                    f"{conexao}: {log.resultado} | contas {log.contas_atualizadas} | "
                    f"criadas {log.transacoes_criadas} | atualizadas "
                    f"{log.transacoes_atualizadas} | removidas {log.transacoes_removidas}"
                )
            )
            if log.mensagem:
                self.stdout.write(log.mensagem)
