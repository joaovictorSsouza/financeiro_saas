"""Vínculo e remoção de conexões (itens da Pluggy)."""

import logging

from django.conf import settings
from django.db import IntegrityError, transaction

from apps.financas.models import ContaFinanceira, Ocorrencia, Transacao

from ..models import ConexaoPluggy
from ..pluggy import ClientePluggy, ErroPluggy, NaoEncontrado
from .sincronizar import atualizar_conexao_com_item

logger = logging.getLogger(__name__)

MENSAGEM_SEM_PERMISSAO = (
    "Sua conta ainda não pode conectar bancos. A integração com o Meu Pluggy está liberada "
    "só para usuários autorizados pelo administrador."
)


class SemPermissaoBanco(Exception):
    def __init__(self, mensagem: str = MENSAGEM_SEM_PERMISSAO):
        super().__init__(mensagem)


class ItemDeOutroUsuario(Exception):
    pass


class ItemInvalido(Exception):
    pass


def exigir_permissao(usuario) -> None:
    if not getattr(usuario, "pode_conectar_banco", False):
        raise SemPermissaoBanco()


def url_do_webhook() -> str | None:
    """URL pública do webhook, só se houver URL https e segredo configurados."""
    base, segredo = settings.API_URL_PUBLICA, settings.PLUGGY_WEBHOOK_SECRET
    if not base.startswith("https://") or not segredo:
        return None
    return f"{base}/api/v1/bancos/webhook/{segredo}/"


def gerar_connect_token(usuario, cliente: ClientePluggy | None = None) -> str:
    exigir_permissao(usuario)
    if cliente is not None:
        return cliente.criar_connect_token(str(usuario.pk), webhook_url=url_do_webhook())
    with ClientePluggy() as novo:
        return novo.criar_connect_token(str(usuario.pk), webhook_url=url_do_webhook())


def vincular_item(
    usuario,
    item_id: str,
    cliente: ClientePluggy | None = None,
    verificar_client_user_id: bool = True,
) -> tuple[ConexaoPluggy, bool]:
    """Valida o item na Pluggy e cria a conexão do usuário. Retorna (conexão, criada).

    - Item já vinculado a outro usuário → `ItemDeOutroUsuario`.
    - Item com `clientUserId` de outra pessoa (o connect token grava o id do nosso usuário)
      → `ItemDeOutroUsuario`. O comando `vincular_item_pluggy` pode pular essa checagem
      para itens criados fora do app (ex.: aplicação demo do Dashboard).
    - Já vinculado ao próprio usuário → reativa e devolve `criada=False` (idempotente).
    A primeira sincronização é enfileirada depois do commit.
    """
    from ..tarefas import enfileirar_sincronizacao

    exigir_permissao(usuario)
    item_id = (item_id or "").strip()
    if not item_id or len(item_id) > 64:
        raise ItemInvalido("Informe o id do item da Pluggy.")

    existente = ConexaoPluggy.objects.filter(pluggy_item_id=item_id).first()
    if existente and existente.usuario_id != usuario.pk:
        raise ItemDeOutroUsuario("Este item já está vinculado a outra conta.")

    proprio = cliente is None
    cliente = cliente or ClientePluggy()
    try:
        item = cliente.obter_item(item_id)
    except NaoEncontrado as erro:
        raise ItemInvalido("Item não encontrado na Pluggy.") from erro
    finally:
        if proprio:
            cliente.fechar()

    dono = str(item.get("clientUserId") or "")
    if verificar_client_user_id and dono and dono != str(usuario.pk):
        raise ItemDeOutroUsuario("Este item foi criado para outra conta.")

    with transaction.atomic():
        if existente:
            conexao, criada = existente, False
            if not conexao.ativa:
                conexao.ativa = True
                conexao.save(update_fields=["ativa", "atualizado_em"])
        else:
            try:
                with transaction.atomic():
                    conexao = ConexaoPluggy.objects.create(usuario=usuario, pluggy_item_id=item_id)
                criada = True
            except IntegrityError as erro:  # corrida: outro request vinculou antes
                conexao = ConexaoPluggy.objects.get(pluggy_item_id=item_id)
                if conexao.usuario_id != usuario.pk:
                    raise ItemDeOutroUsuario("Este item já está vinculado a outra conta.") from erro
                criada = False
        atualizar_conexao_com_item(conexao, item)
        enfileirar_sincronizacao(conexao, "vinculo")
    return conexao, criada


def remover_conexao(
    conexao: ConexaoPluggy, apagar_dados: bool = False, cliente: ClientePluggy | None = None
) -> bool:
    """Remove o item na Pluggy (revoga o acesso do app) e a conexão. Com `apagar_dados`,
    apaga as contas e transações importadas; senão elas viram contas manuais (o saldo fica
    o último vindo do banco). Retorna se o item foi removido na Pluggy (falha lá não impede
    a remoção aqui; fica no log)."""
    removido_na_pluggy = True
    proprio = cliente is None
    cliente = cliente or ClientePluggy()
    try:
        cliente.apagar_item(conexao.pluggy_item_id)
    except NaoEncontrado:
        pass
    except ErroPluggy as erro:
        removido_na_pluggy = False
        logger.warning(
            "Pluggy: não deu para apagar o item da conexão %s (%s).", conexao.pk, erro.codigo
        )
    finally:
        if proprio:
            cliente.fechar()

    with transaction.atomic():
        contas = ContaFinanceira.objects.filter(
            usuario_id=conexao.usuario_id, conexao_pluggy=conexao
        )
        if apagar_dados:
            transacoes = Transacao.objects.filter(usuario_id=conexao.usuario_id, conta__in=contas)
            # Como em `excluir_transacao`: a ocorrência que elas quitavam volta a prevista.
            Ocorrencia.objects.filter(transacao__in=transacoes).update(
                status=Ocorrencia.Status.PREVISTA, transacao=None, paga_em=None
            )
            transacoes.delete()
            contas.delete()
        else:
            contas.update(conexao_pluggy=None, pluggy_account_id="")
        conexao.delete()
    return removido_na_pluggy
