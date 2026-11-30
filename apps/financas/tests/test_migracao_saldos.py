"""Migração 0010: a âncora preserva o saldo informado e tira do "hoje" as transações com
data futura (que viram agendadas)."""

import datetime
import importlib

import pytest
from django.apps import apps
from django.utils import timezone

from apps.financas.services import saldos

from .factories import ContaFinanceiraFactory, TransacaoFactory

pytestmark = pytest.mark.django_db
migracao = importlib.import_module("apps.financas.migrations.0010_ancora_dos_saldos")


def test_ancora_preserva_o_saldo_e_tira_as_futuras_do_hoje(usuario):
    hoje = timezone.localdate()
    # Como antes da mudança: o saldo armazenado já incluía todas as transações.
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=1_000, saldo_inicial_centavos=0)
    TransacaoFactory(
        usuario=usuario, conta=conta, data=hoje - datetime.timedelta(days=3), valor_centavos=200
    )
    TransacaoFactory(
        usuario=usuario, conta=conta, data=hoje + datetime.timedelta(days=10), valor_centavos=300
    )
    TransacaoFactory(usuario=usuario, conta=conta, data=hoje, valor_centavos=50, tipo="entrada")
    pluggy = ContaFinanceiraFactory(
        usuario=usuario, saldo_centavos=7_777, pluggy_account_id="p-1", saldo_inicial_centavos=0
    )

    migracao.criar_ancoras(apps, None)

    conta.refresh_from_db()
    assert conta.saldo_inicial_centavos == 1_000 + 200 + 300 - 50
    # Hoje: o saldo antigo sem a saída futura de 300 (que agora é agendada).
    assert saldos.saldo_hoje(conta, hoje) == 1_000 + 300
    # Depois da data da agendada, volta ao que estava armazenado.
    assert saldos.saldo_hoje(conta, hoje + datetime.timedelta(days=10)) == 1_000
    pluggy.refresh_from_db()
    assert (pluggy.saldo_centavos, pluggy.saldo_inicial_centavos) == (7_777, 0)


def test_sem_transacao_futura_o_saldo_nao_muda(usuario):
    hoje = timezone.localdate()
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=5_000, saldo_inicial_centavos=0)
    TransacaoFactory(usuario=usuario, conta=conta, data=hoje, valor_centavos=1_500)
    migracao.criar_ancoras(apps, None)
    conta.refresh_from_db()
    assert saldos.saldo_hoje(conta, hoje) == 5_000


def test_desfazer_volta_ao_saldo_armazenado(usuario):
    hoje = timezone.localdate()
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_inicial_centavos=1_000)
    TransacaoFactory(
        usuario=usuario, conta=conta, data=hoje + datetime.timedelta(days=5), valor_centavos=400
    )
    migracao.desfazer_ancoras(apps, None)
    conta.refresh_from_db()
    assert conta.saldo_centavos == 600
