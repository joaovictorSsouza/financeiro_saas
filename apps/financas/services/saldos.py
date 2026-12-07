"""Saldo das contas a partir da âncora (sem saldo armazenado nas contas manuais).

- Conta manual com `data_ancora` (D): `saldo_inicial_centavos` é o saldo no INÍCIO do dia
  D. Transações com data < D já estão absorvidas nele; as de data >= D entram (inclusive
  as do próprio dia D, mesmo criadas depois do ajuste):
      saldo em X = âncora - efeito(data < D) + efeito(data <= X)
  Para X >= D isso é âncora + efeito(D <= data <= X): um lançamento retroativo (data < D)
  muda só o passado, nunca o saldo de hoje.
- Conta manual sem `data_ancora` (contas antigas): a âncora é o saldo "antes de todas as
  transações cadastradas": saldo em X = âncora + efeito(data <= X).
- Conta da Pluggy: `saldo_centavos` é o saldo de hoje vindo do banco; para outras datas,
  a âncora equivalente é esse saldo menos o efeito das transações até hoje.

Transação com data futura (agendada) só entra quando a data chega. O efeito conta as
ignoradas (uma transferência move dinheiro de verdade) e não conta as partes de uma
divisão (a original já conta).
"""

import datetime

from django.db import transaction
from django.db.models import BigIntegerField, Case, F, OuterRef, Q, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce

from apps.financas.models import AjusteSaldo, ContaFinanceira, Transacao

EFEITO = Case(
    When(tipo=Transacao.Tipo.ENTRADA, then=F("valor_centavos")),
    default=-F("valor_centavos"),
    output_field=BigIntegerField(),
)
Q_DO_SALDO = Q(transacao_pai__isnull=True)
# Depois da âncora: data >= data_ancora, ou a conta não tem data (antes de tudo).
Q_DEPOIS_DA_ANCORA = Q(conta__data_ancora__isnull=True) | Q(data__gte=F("conta__data_ancora"))


class SaldoDaPluggy(Exception):
    """O saldo de uma conta conectada vem do banco e não pode ser ajustado."""


def _efeito_desde_a_ancora(hoje: datetime.date):
    return Subquery(
        Transacao.objects.filter(
            Q_DO_SALDO, Q_DEPOIS_DA_ANCORA, conta=OuterRef("pk"), data__lte=hoje
        )
        .order_by()
        .values("conta")
        .annotate(total=Sum(EFEITO))
        .values("total"),
        output_field=BigIntegerField(),
    )


def com_saldo(queryset, hoje: datetime.date):
    """Anota `saldo_hoje` (centavos) em cada conta, na mesma query."""
    return queryset.annotate(
        saldo_hoje=Case(
            When(
                pluggy_account_id="",
                then=F("saldo_inicial_centavos") + Coalesce(_efeito_desde_a_ancora(hoje), Value(0)),
            ),
            default=F("saldo_centavos"),
            output_field=BigIntegerField(),
        )
    )


def _efeito(conta: ContaFinanceira, **filtro) -> int:
    return Transacao.objects.filter(Q_DO_SALDO, conta=conta, **filtro).aggregate(
        total=Coalesce(Sum(EFEITO), Value(0))
    )["total"]


def efeito_ate(conta: ContaFinanceira, data: datetime.date) -> int:
    """Efeito das transações com data <= `data` que contam no saldo (as anteriores à
    âncora datada já estão nela)."""
    if conta.data_ancora:
        return _efeito(conta, data__gte=conta.data_ancora, data__lte=data)
    return _efeito(conta, data__lte=data)


def saldo_hoje(conta: ContaFinanceira, hoje: datetime.date) -> int:
    if not conta.manual:
        return conta.saldo_centavos
    return conta.saldo_inicial_centavos + efeito_ate(conta, hoje)


def ancorar_conta_nova(conta: ContaFinanceira, saldo: int, hoje: datetime.date) -> None:
    """Conta nova: o saldo informado é o de hoje, então a âncora é o início de hoje.
    Lançamentos de dias anteriores, feitos depois, não mudam o saldo de hoje. Não salva."""
    conta.saldo_inicial_centavos = saldo
    conta.data_ancora = hoje


@transaction.atomic
def ajustar_saldo(conta: ContaFinanceira, saldo: int, hoje: datetime.date) -> AjusteSaldo:
    """O usuário informou o saldo real de hoje de uma conta manual.

    A âncora passa a ser o início de hoje: âncora = saldo informado - efeito das
    transações de hoje já cadastradas, para que o saldo de hoje fique exatamente igual ao
    informado. Nenhuma transação é apagada; o ajuste fica no histórico (`AjusteSaldo`)."""
    if not conta.manual:
        raise SaldoDaPluggy("O saldo de uma conta conectada vem do banco.")
    conta = ContaFinanceira.objects.select_for_update().get(pk=conta.pk)
    anterior = saldo_hoje(conta, hoje)
    ajuste = AjusteSaldo(
        usuario_id=conta.usuario_id,
        conta=conta,
        data=hoje,
        saldo_anterior_centavos=anterior,
        saldo_novo_centavos=saldo,
        ancora_anterior_centavos=conta.saldo_inicial_centavos,
        data_ancora_anterior=conta.data_ancora,
    )
    conta.data_ancora = hoje
    conta.saldo_inicial_centavos = saldo - _efeito(conta, data=hoje)
    conta.save(update_fields=["saldo_inicial_centavos", "data_ancora", "atualizado_em"])
    ajuste.save()
    return ajuste
