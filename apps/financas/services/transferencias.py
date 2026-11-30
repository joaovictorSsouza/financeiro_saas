"""Transferência entre contas próprias, incluindo "pagar a fatura do cartão".

São duas transações ligadas pelo mesmo `transferencia`: a saída na origem e a entrada no
destino, as duas ignoradas (não contam como despesa nem receita) e sem categoria. O saldo
das duas contas muda (o efeito no saldo conta as ignoradas). Com data futura, as duas são
agendadas: entram na projeção e só mexem no saldo quando a data chega.

Regras de edição (aplicadas em `transacoes.py`): valor e data valem para as duas pernas;
a conta e a descrição são de cada perna; apagar uma apaga a outra.
"""

import datetime
import uuid

from django.db import transaction

from apps.financas.models import ContaFinanceira, Transacao


class TransferenciaInvalida(Exception):
    pass


def descricoes(origem: ContaFinanceira, destino: ContaFinanceira) -> tuple[str, str]:
    if destino.cartao:
        texto = f"Pagamento da fatura {destino.nome}"
        return texto, texto
    return f"Transferência para {destino.nome}", f"Transferência de {origem.nome}"


@transaction.atomic
def criar_transferencia(
    usuario,
    *,
    origem: ContaFinanceira,
    destino: ContaFinanceira,
    valor_centavos: int,
    data: datetime.date,
    descricao: str = "",
    observacao: str = "",
) -> tuple[Transacao, Transacao]:
    if origem.pk == destino.pk:
        raise TransferenciaInvalida("A conta de origem e a de destino precisam ser diferentes.")
    if origem.cartao:
        raise TransferenciaInvalida("A origem não pode ser um cartão de crédito.")
    if valor_centavos <= 0:
        raise TransferenciaInvalida("O valor deve ser positivo.")
    texto_saida, texto_entrada = descricoes(origem, destino)
    grupo = uuid.uuid4()
    comum = {
        "usuario": usuario,
        "data": data,
        "valor_centavos": valor_centavos,
        "ignorada": True,
        "ignorada_definida_manualmente": True,
        "categoria": None,
        # Sem categoria de propósito: as regras não devem categorizar uma transferência.
        "categoria_definida_manualmente": True,
        "observacao": observacao,
        "transferencia": grupo,
    }
    saida = Transacao.objects.create(
        conta=origem, tipo=Transacao.Tipo.SAIDA, descricao=descricao or texto_saida, **comum
    )
    entrada = Transacao.objects.create(
        conta=destino, tipo=Transacao.Tipo.ENTRADA, descricao=descricao or texto_entrada, **comum
    )
    return saida, entrada


def outra_perna(t: Transacao) -> Transacao | None:
    if not t.transferencia:
        return None
    return (
        Transacao.objects.filter(usuario_id=t.usuario_id, transferencia=t.transferencia)
        .exclude(pk=t.pk)
        .first()
    )
