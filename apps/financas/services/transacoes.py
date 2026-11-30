"""Criação, edição e exclusão de transações.

O saldo das contas não é armazenado: é calculado a partir da âncora e das transações até
a data (`saldos.py`). Por isso aqui não há ajuste de saldo, e uma transação com data futura
(agendada) só mexe no saldo quando a data chega.
"""

from django.db import transaction

from apps.financas.models import Ocorrencia, Transacao

from .casamento import casar_perto_de
from .regras import aplicar_regras
from .transferencias import outra_perna

# Numa perna de transferência, estes campos valem para as duas.
CAMPOS_COMPARTILHADOS_NA_TRANSFERENCIA = ("valor_centavos", "data")


@transaction.atomic
def criar_transacao(usuario, casar: bool = True, **dados) -> Transacao:
    """Informar a categoria na criação conta como escolha manual; sem categoria, aplica as
    regras do usuário.

    `casar=False` pula o casamento com ocorrências (a importação do banco cria muitas de uma
    vez e casa os meses afetados no fim)."""
    t = Transacao(usuario=usuario, **dados)
    if t.categoria_id is not None and "categoria_definida_manualmente" not in dados:
        t.categoria_definida_manualmente = True
    if t.categoria_id is None:
        aplicar_regras(t, salvar=False)
    t.save()
    if casar:
        _casar(t)
    return t


def _casar(t: Transacao) -> None:
    if t.transacao_pai_id is None:
        casar_perto_de(t.usuario_id, t.data)


def _liberar_ocorrencia(t: Transacao) -> None:
    """Se a transação quitava uma ocorrência, ela volta a prevista."""
    Ocorrencia.objects.filter(transacao=t).update(
        status=Ocorrencia.Status.PREVISTA, transacao=None, paga_em=None
    )


@transaction.atomic
def atualizar_transacao(
    t: Transacao, pelo_usuario: bool = True, casar: bool = True, **dados
) -> Transacao:
    """Mudar a categoria ou `ignorada` pela edição marca o campo como escolha do usuário
    (a sincronização com o banco não mexe mais nele). A sincronização chama com
    `pelo_usuario=False`."""
    categoria_anterior = t.categoria_id
    tipo_e_ignorada_anteriores = (t.tipo, t.ignorada)
    for campo, valor in dados.items():
        setattr(t, campo, valor)
    if pelo_usuario and "categoria" in dados and t.categoria_id != categoria_anterior:
        t.categoria_definida_manualmente = t.categoria_id is not None
    if pelo_usuario and "ignorada" in dados and t.ignorada != tipo_e_ignorada_anteriores[1]:
        t.ignorada_definida_manualmente = True
    t.save()
    if t.transferencia:
        _propagar_na_transferencia(t, dados)
    if (t.tipo, t.ignorada) != tipo_e_ignorada_anteriores:
        _liberar_ocorrencia(t)
        t.partes.update(ignorada=t.ignorada)
    if casar:
        _casar(t)
    return t


def _propagar_na_transferencia(t: Transacao, dados: dict) -> None:
    mudou = {c: getattr(t, c) for c in CAMPOS_COMPARTILHADOS_NA_TRANSFERENCIA if c in dados}
    outra = outra_perna(t)
    if outra and mudou:
        for campo, valor in mudou.items():
            setattr(outra, campo, valor)
        outra.save(update_fields=[*mudou, "atualizado_em"])


@transaction.atomic
def excluir_transacao(t: Transacao) -> None:
    """Apagar uma perna de transferência apaga a outra."""
    if t.transferencia:
        Transacao.objects.filter(usuario_id=t.usuario_id, transferencia=t.transferencia).exclude(
            pk=t.pk
        ).delete()
    _liberar_ocorrencia(t)
    t.delete()


class DivisaoInvalida(Exception):
    pass


@transaction.atomic
def dividir_transacao(t: Transacao, itens: list[dict]) -> Transacao:
    """Divide a transação em partes (cada uma com categoria e valor). A original fica com
    `dividida=True` e sai das somas; as partes entram no lugar dela. Dividir de novo
    substitui a divisão anterior. Não mexe no saldo (a original já contou)."""
    if t.transacao_pai_id:
        raise DivisaoInvalida("Não é possível dividir uma parte de outra divisão.")
    if t.transferencia:
        raise DivisaoInvalida("Uma transferência entre contas não pode ser dividida.")
    if len(itens) < 2:
        raise DivisaoInvalida("Informe pelo menos 2 partes.")
    if sum(item["valor_centavos"] for item in itens) != t.valor_centavos:
        raise DivisaoInvalida("A soma das partes deve ser igual ao valor da transação.")

    t.partes.all().delete()
    Transacao.objects.bulk_create(
        Transacao(
            usuario_id=t.usuario_id,
            conta_id=t.conta_id,
            data=t.data,
            tipo=t.tipo,
            origem=t.origem,
            ignorada=t.ignorada,
            descricao=item.get("descricao") or t.descricao,
            descricao_original=t.descricao_original,
            observacao=item.get("observacao", ""),
            valor_centavos=item["valor_centavos"],
            categoria=item["categoria"],
            categoria_definida_manualmente=True,
            transacao_pai=t,
        )
        for item in itens
    )
    t.dividida = True
    t.save(update_fields=["dividida", "atualizado_em"])
    return t


@transaction.atomic
def desfazer_divisao(t: Transacao) -> Transacao:
    t.partes.all().delete()
    t.dividida = False
    t.save(update_fields=["dividida", "atualizado_em"])
    return t
