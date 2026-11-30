"""Saldo das contas a partir da âncora (sem saldo armazenado nas contas manuais).

- Conta manual: saldo em X = `saldo_inicial_centavos` (âncora) + efeito das transações com
  data <= X. Transação com data futura (agendada) só entra quando a data chega.
- Conta da Pluggy: `saldo_centavos` é o saldo de hoje vindo do banco; para outras datas,
  a âncora equivalente é esse saldo menos o efeito das transações até hoje.

O efeito conta as ignoradas (uma transferência move dinheiro de verdade) e não conta as
partes de uma divisão (a original já conta).
"""

import datetime

from django.db.models import BigIntegerField, Case, F, OuterRef, Q, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce

from apps.financas.models import ContaFinanceira, Transacao

EFEITO = Case(
    When(tipo=Transacao.Tipo.ENTRADA, then=F("valor_centavos")),
    default=-F("valor_centavos"),
    output_field=BigIntegerField(),
)
Q_DO_SALDO = Q(transacao_pai__isnull=True)


def _efeito_ate(hoje: datetime.date):
    return Subquery(
        Transacao.objects.filter(Q_DO_SALDO, conta=OuterRef("pk"), data__lte=hoje)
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
                then=F("saldo_inicial_centavos") + Coalesce(_efeito_ate(hoje), Value(0)),
            ),
            default=F("saldo_centavos"),
            output_field=BigIntegerField(),
        )
    )


def efeito_ate(conta: ContaFinanceira, data: datetime.date) -> int:
    return Transacao.objects.filter(Q_DO_SALDO, conta=conta, data__lte=data).aggregate(
        total=Coalesce(Sum(EFEITO), Value(0))
    )["total"]


def saldo_hoje(conta: ContaFinanceira, hoje: datetime.date) -> int:
    if not conta.manual:
        return conta.saldo_centavos
    return conta.saldo_inicial_centavos + efeito_ate(conta, hoje)


def definir_saldo_hoje(conta: ContaFinanceira, saldo: int, hoje: datetime.date) -> None:
    """O usuário informou o saldo de hoje de uma conta manual: ajusta a âncora para que as
    transações até hoje deem esse saldo (as agendadas continuam de fora). Não salva."""
    conta.saldo_inicial_centavos = saldo - (efeito_ate(conta, hoje) if conta.pk else 0)
