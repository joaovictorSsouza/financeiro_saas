from django.core.management.base import BaseCommand, CommandError

from apps.accounts.managers import normalizar_email
from apps.accounts.models import Usuario
from apps.bancos.pluggy import ErroPluggy
from apps.bancos.services import conexoes


class Command(BaseCommand):
    help = (
        "Vincula um item da Pluggy (ex.: criado na aplicação demo do Dashboard) a um usuário "
        "e enfileira a primeira sincronização. Exige pode_conectar_banco."
    )

    def add_arguments(self, parser):
        parser.add_argument("email", help="E-mail do usuário.")
        parser.add_argument("item_id", help="Id do item na Pluggy.")
        parser.add_argument(
            "--verificar-client-user-id",
            action="store_true",
            help="Recusa o item se o clientUserId dele for de outra pessoa (o padrão aceita, "
            "porque itens criados fora do app não têm o nosso id).",
        )

    def handle(self, *args, email, item_id, verificar_client_user_id, **opcoes):
        try:
            usuario = Usuario.objects.get(email=normalizar_email(email))
        except Usuario.DoesNotExist as erro:
            raise CommandError(f"Usuário {email} não encontrado.") from erro
        try:
            conexao, criada = conexoes.vincular_item(
                usuario, item_id, verificar_client_user_id=verificar_client_user_id
            )
        except conexoes.SemPermissaoBanco as erro:
            raise CommandError(
                f"{email} não tem pode_conectar_banco. Libere no admin (Usuários)."
            ) from erro
        except (conexoes.ItemDeOutroUsuario, conexoes.ItemInvalido) as erro:
            raise CommandError(str(erro)) from erro
        except ErroPluggy as erro:
            raise CommandError(f"Erro na Pluggy ({erro.codigo}).") from erro
        situacao = "vinculado" if criada else "já estava vinculado (reativado se preciso)"
        self.stdout.write(self.style.SUCCESS(f"Item {situacao}: {conexao.instituicao or '-'}"))
        self.stdout.write(f"Conexão: {conexao.pk} | status: {conexao.status or '-'}")
        self.stdout.write("Primeira sincronização enfileirada (o worker qcluster precisa rodar).")
