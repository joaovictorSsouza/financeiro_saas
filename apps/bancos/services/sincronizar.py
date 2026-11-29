"""Sincronização de uma conexão (item) da Pluggy com as contas e transações do usuário.

1. Busca o item e atualiza o status da conexão.
2. Busca as contas e cria/atualiza `ContaFinanceira` pelo `pluggy_account_id`.
3. Busca as transações de cada conta desde a última sincronização menos 7 dias (conta
   nova: `PLUGGY_DIAS_PRIMEIRA_SYNC`, padrão 365), todas as páginas antes de gravar.
4. Upsert por `pluggy_transaction_id`. Nunca sobrescreve categoria manual, `ignorada`
   definida pelo usuário, observação nem descrição editada.
5. Transação que sumiu da janela consultada: marca `removida_na_origem_em` (e ignora, se
   não tem intervenção do usuário). Nunca apaga; só o evento `transactions/deleted` apaga.
   Trava: se mais de 20% da janela sumir de uma vez, não marca nada e o log fica parcial.
6. Casa as ocorrências dos meses afetados.

Idempotente: rodar duas vezes seguidas não duplica nada. Uma conta com erro não aborta as
outras (o resultado fica parcial). Logs sem descrições nem valores.
"""

import datetime
import logging
from dataclasses import dataclass, field

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.financas.datas import primeiro_dia
from apps.financas.models import ContaFinanceira, Transacao
from apps.financas.services.casamento import TOLERANCIA_DIAS, casar_ocorrencias
from apps.financas.services.transacoes import (
    atualizar_transacao,
    criar_transacao,
    excluir_transacao,
)

from ..models import ConexaoPluggy, SincronizacaoLog
from ..pluggy import ClientePluggy, ErroPluggy, NaoEncontrado, SegredoExpirado
from . import conversao
from .categorias import Categorizador, deve_ignorar

logger = logging.getLogger(__name__)

DIAS_DE_FOLGA = 7
LIMITE_REMOCAO = 0.20  # mais que 20% da janela sumindo de uma vez = suspeito
TRAVA_SINCRONIZACAO = datetime.timedelta(minutes=30)

# Campos que a Pluggy pode atualizar numa transação já importada.
CAMPOS_DO_BANCO = (
    "data",
    "valor_centavos",
    "tipo",
    "descricao_original",
    "parcela_atual",
    "total_parcelas",
    "status",
    "pluggy_categoria_id",
)
# Travados numa transação dividida (as partes dependem deles).
CAMPOS_TRAVADOS_NA_DIVIDIDA = {"data", "valor_centavos", "tipo"}


@dataclass
class Contagem:
    contas: int = 0
    criadas: int = 0
    atualizadas: int = 0
    removidas: int = 0
    erros: list[str] = field(default_factory=list)
    parcial: bool = False
    meses: set = field(default_factory=set)


class SincronizacaoEmAndamento(Exception):
    pass


def _texto_erro(erro: Exception) -> str:
    """Mensagem segura para o log: só o tipo e o código (nada de corpo de resposta)."""
    if isinstance(erro, ErroPluggy):
        status = f" {erro.status}" if erro.status else ""
        return f"{erro.codigo}{status}"
    return type(erro).__name__


def _meses_perto(data: datetime.date) -> set[datetime.date]:
    folga = datetime.timedelta(days=TOLERANCIA_DIAS)
    return {primeiro_dia(data - folga), primeiro_dia(data), primeiro_dia(data + folga)}


# --- Trava ---------------------------------------------------------------------------


def _travar(conexao: ConexaoPluggy) -> bool:
    agora = timezone.now()
    livre = Q(sincronizando_desde__isnull=True) | Q(
        sincronizando_desde__lt=agora - TRAVA_SINCRONIZACAO
    )
    return bool(
        ConexaoPluggy.objects.filter(livre, pk=conexao.pk).update(
            sincronizando_desde=agora, sincronizacao_solicitada_em=None
        )
    )


def _destravar(conexao: ConexaoPluggy) -> None:
    ConexaoPluggy.objects.filter(pk=conexao.pk).update(sincronizando_desde=None)


# --- Item ----------------------------------------------------------------------------


def atualizar_conexao_com_item(conexao: ConexaoPluggy, item: dict) -> None:
    erro = item.get("error") or {}
    conector = item.get("connector") or {}
    conexao.status = (item.get("status") or "")[:40]
    conexao.status_execucao = (item.get("executionStatus") or "")[:60]
    conexao.ultimo_erro = (erro.get("message") or erro.get("code") or "")[:500]
    if conector.get("name"):
        conexao.instituicao = conector["name"][:120]
    conexao.consentimento_expira_em = conversao.data_hora(item.get("consentExpiresAt"))
    conexao.atualizado_na_pluggy_em = conversao.data_hora(item.get("lastUpdatedAt"))
    conexao.save(
        update_fields=[
            "status",
            "status_execucao",
            "ultimo_erro",
            "instituicao",
            "consentimento_expira_em",
            "atualizado_na_pluggy_em",
            "atualizado_em",
        ]
    )


# --- Contas --------------------------------------------------------------------------


def _upsert_conta(conexao: ConexaoPluggy, conta_pluggy: dict) -> tuple[ContaFinanceira, bool]:
    """Retorna (conta, nova). Conta de outro usuário com o mesmo id → erro (isolamento)."""
    pluggy_id = str(conta_pluggy["id"])
    campos = conversao.campos_da_conta(conta_pluggy, conexao.instituicao)
    existente = ContaFinanceira.objects.filter(pluggy_account_id=pluggy_id).first()
    if existente and existente.usuario_id != conexao.usuario_id:
        raise ErroPluggy("Conta da Pluggy já vinculada a outro usuário.", codigo="CONTA_ALHEIA")
    if existente is None:
        conta = ContaFinanceira.objects.create(
            usuario_id=conexao.usuario_id,
            conexao_pluggy=conexao,
            pluggy_account_id=pluggy_id,
            **campos,
        )
        return conta, True
    # O nome e o tipo podem ter sido editados pelo usuário: só saldo, limite e vínculo
    # vêm sempre do banco.
    existente.saldo_centavos = campos["saldo_centavos"]
    existente.limite_centavos = campos["limite_centavos"]
    existente.conexao_pluggy = conexao
    if not existente.instituicao:
        existente.instituicao = campos["instituicao"]
    existente.save(
        update_fields=[
            "saldo_centavos",
            "limite_centavos",
            "conexao_pluggy",
            "instituicao",
            "atualizado_em",
        ]
    )
    return existente, False


# --- Transações ----------------------------------------------------------------------


def _data_inicio(conexao: ConexaoPluggy, conta_nova: bool, hoje: datetime.date):
    if conta_nova or conexao.ultima_sincronizacao is None:
        return hoje - datetime.timedelta(days=settings.PLUGGY_DIAS_PRIMEIRA_SYNC)
    ultima = timezone.localdate(conexao.ultima_sincronizacao)
    return min(ultima, hoje) - datetime.timedelta(days=DIAS_DE_FOLGA)


def _ignorar_automatico(transacao_pluggy: dict, categorizador: Categorizador) -> bool:
    return deve_ignorar(transacao_pluggy, categorizador.pai(transacao_pluggy.get("categoryId")))


def _criar(conta, transacao_pluggy, campos, categorizador, contagem) -> None:
    rascunho = Transacao(usuario_id=conta.usuario_id, **campos)
    categoria = categorizador.categoria(rascunho, transacao_pluggy.get("category") or "")
    criar_transacao(
        conta.usuario,
        casar=False,
        conta=conta,
        origem=Transacao.Origem.BANCO,
        pluggy_transaction_id=str(transacao_pluggy["id"]),
        categoria=categoria,
        categoria_definida_manualmente=False,
        ignorada=_ignorar_automatico(transacao_pluggy, categorizador),
        **campos,
    )
    contagem.criadas += 1
    contagem.meses |= _meses_perto(campos["data"])


def _atualizar(t: Transacao, transacao_pluggy, campos, categorizador, contagem) -> None:
    mudancas = {}
    for campo in CAMPOS_DO_BANCO:
        if t.dividida and campo in CAMPOS_TRAVADOS_NA_DIVIDIDA:
            continue
        if getattr(t, campo) != campos[campo]:
            mudancas[campo] = campos[campo]
    if t.removida_na_origem_em is not None:
        mudancas["removida_na_origem_em"] = None  # voltou a aparecer na Pluggy

    # Para decidir a categoria e `ignorada`, a transação já com os dados novos.
    for campo, valor in mudancas.items():
        setattr(t, campo, valor)
    if not t.categoria_definida_manualmente and not t.dividida:
        categoria = categorizador.categoria(t, transacao_pluggy.get("category") or "")
        if (categoria.pk if categoria else None) != t.categoria_id:
            mudancas["categoria"] = categoria
    if not t.ignorada_definida_manualmente:
        ignorada = _ignorar_automatico(transacao_pluggy, categorizador)
        if ignorada != t.ignorada:
            mudancas["ignorada"] = ignorada
    if not mudancas:
        return

    original = Transacao.objects.get(pk=t.pk)  # o serviço calcula o efeito a partir do banco
    data_anterior = original.data
    atualizar_transacao(original, pelo_usuario=False, casar=False, **mudancas)
    contagem.atualizadas += 1
    contagem.meses |= _meses_perto(data_anterior) | _meses_perto(original.data)


def _marcar_sumidas(conta, desde, ids_recebidos: set[str], contagem: Contagem) -> None:
    """Sumiu da janela consultada: nunca apaga. Marca e, sem intervenção, ignora."""
    na_janela = Transacao.objects.filter(
        usuario_id=conta.usuario_id,
        conta=conta,
        data__gte=desde,
        transacao_pai__isnull=True,
        removida_na_origem_em__isnull=True,
    ).exclude(pluggy_transaction_id="")
    total = na_janela.count()
    sumidas = [t for t in na_janela if t.pluggy_transaction_id not in ids_recebidos]
    if not sumidas:
        return
    if len(sumidas) > total * LIMITE_REMOCAO:
        contagem.parcial = True
        contagem.erros.append(
            f"conta {conta.pk}: {len(sumidas)} de {total} transações sumiram da Pluggy de uma "
            "vez; nada foi marcado (trava de segurança)."
        )
        return
    agora = timezone.now()
    for t in sumidas:
        mudancas = {"removida_na_origem_em": agora}
        if not t.tem_intervencao_do_usuario:
            mudancas["ignorada"] = True
        atualizar_transacao(t, pelo_usuario=False, casar=False, **mudancas)
        contagem.removidas += 1
        contagem.meses |= _meses_perto(t.data)


def _sincronizar_conta(cliente, conexao, conta, conta_pluggy, conta_nova, categorizador, hoje):
    """Uma conta, numa transação própria. Busca todas as páginas antes de gravar: um erro
    de paginação aborta a conta inteira sem gravar nada nem marcar sumidas."""
    contagem = Contagem()
    credito = conta_pluggy.get("type") == conversao.TIPO_CONTA_CREDITO
    desde = _data_inicio(conexao, conta_nova, hoje)
    recebidas = list(cliente.iterar_transacoes(str(conta_pluggy["id"]), desde))

    with transaction.atomic():
        ids = {str(tp["id"]) for tp in recebidas if tp.get("id")}
        existentes = {
            t.pluggy_transaction_id: t
            for t in Transacao.objects.filter(pluggy_transaction_id__in=ids)
        }
        for tp in recebidas:
            if not tp.get("id"):
                continue
            campos = conversao.campos_da_transacao(tp, credito)
            if campos is None:
                continue
            t = existentes.get(str(tp["id"]))
            if t is None:
                _criar(conta, tp, campos, categorizador, contagem)
            elif t.usuario_id != conta.usuario_id:
                raise ErroPluggy("Transação da Pluggy de outro usuário.", codigo="TRANSACAO_ALHEIA")
            else:
                _atualizar(t, tp, campos, categorizador, contagem)
        _marcar_sumidas(conta, desde, ids, contagem)
    return contagem


def _pais_das_categorias(cliente) -> dict[str, str]:
    """{id: nome da categoria pai}. Falhar aqui não impede a sincronização."""
    try:
        categorias = cliente.listar_categorias()
    except ErroPluggy as erro:
        logger.warning("Pluggy: não deu para listar as categorias (%s).", _texto_erro(erro))
        return {}
    return {str(c["id"]): c.get("parentDescription") or "" for c in categorias if c.get("id")}


# --- Orquestração --------------------------------------------------------------------


def sincronizar_conexao(
    conexao: ConexaoPluggy,
    motivo: str = SincronizacaoLog.Motivo.MANUAL,
    cliente: ClientePluggy | None = None,
) -> SincronizacaoLog:
    """Sincroniza a conexão e grava o `SincronizacaoLog`. Uma conexão já sincronizando
    (outra tarefa) levanta `SincronizacaoEmAndamento`."""
    if not _travar(conexao):
        raise SincronizacaoEmAndamento(str(conexao.pk))
    proprio_cliente = cliente is None
    cliente = cliente or ClientePluggy()
    iniciada = timezone.now()
    total = Contagem()
    codigo_erro = ""
    falhou = False
    try:
        try:
            item = cliente.obter_item(conexao.pluggy_item_id)
        except NaoEncontrado:
            conexao.ativa = False
            conexao.status = "NAO_ENCONTRADO"
            conexao.ultimo_erro = "O item não existe mais na Pluggy."
            conexao.save(update_fields=["ativa", "status", "ultimo_erro", "atualizado_em"])
            raise
        atualizar_conexao_com_item(conexao, item)

        contas_pluggy = cliente.listar_contas(conexao.pluggy_item_id)
        categorizador = Categorizador(conexao.usuario, _pais_das_categorias(cliente))
        hoje = timezone.localdate()
        for conta_pluggy in contas_pluggy:
            try:
                with transaction.atomic():
                    conta, nova = _upsert_conta(conexao, conta_pluggy)
                total.contas += 1
                parcial = _sincronizar_conta(
                    cliente, conexao, conta, conta_pluggy, nova, categorizador, hoje
                )
            except SegredoExpirado:
                raise
            except Exception as erro:  # uma conta com erro não derruba as outras
                logger.warning(
                    "Pluggy: erro na conta %s da conexão %s (%s).",
                    conta_pluggy.get("id"),
                    conexao.pk,
                    _texto_erro(erro),
                    exc_info=not isinstance(erro, ErroPluggy),
                )
                total.parcial = True
                total.erros.append(f"conta {conta_pluggy.get('id')}: {_texto_erro(erro)}")
                continue
            total.criadas += parcial.criadas
            total.atualizadas += parcial.atualizadas
            total.removidas += parcial.removidas
            total.erros += parcial.erros
            total.parcial = total.parcial or parcial.parcial
            total.meses |= parcial.meses

        for mes in sorted(total.meses):
            casar_ocorrencias(conexao.usuario_id, mes)
    except Exception as erro:
        falhou = True
        codigo_erro = erro.codigo if isinstance(erro, ErroPluggy) else "ERRO_INTERNO"
        total.erros.insert(0, _texto_erro(erro))
        if isinstance(erro, SegredoExpirado):
            total.erros.insert(0, str(erro))
            conexao.ultimo_erro = str(erro)[:500]
            conexao.save(update_fields=["ultimo_erro", "atualizado_em"])
        logger.error(
            "Pluggy: sincronização da conexão %s falhou (%s).",
            conexao.pk,
            _texto_erro(erro),
            exc_info=not isinstance(erro, ErroPluggy),
        )
    finally:
        _destravar(conexao)
        if proprio_cliente:
            cliente.fechar()

    if falhou:
        resultado = SincronizacaoLog.Resultado.ERRO
    elif total.parcial:
        resultado = SincronizacaoLog.Resultado.PARCIAL
    else:
        resultado = SincronizacaoLog.Resultado.SUCESSO
        # Só avança a janela quando tudo deu certo; senão a próxima pega o mesmo período.
        conexao.ultima_sincronizacao = iniciada
        conexao.save(update_fields=["ultima_sincronizacao", "atualizado_em"])

    log = SincronizacaoLog.objects.create(
        conexao=conexao,
        motivo=motivo,
        iniciada_em=iniciada,
        finalizada_em=timezone.now(),
        resultado=resultado,
        contas_atualizadas=total.contas,
        transacoes_criadas=total.criadas,
        transacoes_atualizadas=total.atualizadas,
        transacoes_removidas=total.removidas,
        codigo_erro=codigo_erro[:40],
        mensagem="\n".join(total.erros)[:4000],
    )
    logger.info(
        "Pluggy: conexão %s sincronizada (%s): %s contas, %s criadas, %s atualizadas, "
        "%s removidas.",
        conexao.pk,
        resultado,
        total.contas,
        total.criadas,
        total.atualizadas,
        total.removidas,
    )
    return log


@transaction.atomic
def remover_transacoes(conexao: ConexaoPluggy, ids: list[str]) -> dict:
    """Evento `transactions/deleted`: apaga (pelo serviço) as que não têm intervenção do
    usuário; as outras ficam, marcadas como removidas na origem. Só mexe nas transações das
    contas desta conexão (isolamento entre usuários)."""
    ids = [str(i) for i in ids if i]
    transacoes = Transacao.objects.select_for_update().filter(
        usuario_id=conexao.usuario_id,
        conta__conexao_pluggy=conexao,
        pluggy_transaction_id__in=ids,
    )
    apagadas = marcadas = 0
    meses: set = set()
    agora = timezone.now()
    for t in transacoes:
        meses |= _meses_perto(t.data)
        if t.tem_intervencao_do_usuario:
            if t.removida_na_origem_em is None:
                atualizar_transacao(t, pelo_usuario=False, casar=False, removida_na_origem_em=agora)
                marcadas += 1
        else:
            excluir_transacao(t)
            apagadas += 1
    for mes in sorted(meses):
        casar_ocorrencias(conexao.usuario_id, mes)
    return {"apagadas": apagadas, "marcadas": marcadas}
