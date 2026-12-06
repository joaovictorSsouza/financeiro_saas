"""Planejamento do mês: agendadas, acumulado entre meses, cartão, sem contagem dupla,
atrasadas de meses anteriores, mês passado e "tudo pago"."""

import datetime

import pytest

from apps.dashboard import services
from apps.dashboard.projecao import Planejamento, janela_para
from apps.financas.models import Ocorrencia, Recorrencia
from apps.financas.services import saldos
from apps.financas.services.ocorrencias import sincronizar_recorrencia
from apps.financas.services.transacoes import criar_transacao
from apps.financas.services.transferencias import criar_transferencia
from apps.financas.tests.factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    RecorrenciaFactory,
)

pytestmark = pytest.mark.django_db
d = datetime.date
NOV, DEZ, JAN = d(2026, 11, 1), d(2026, 12, 1), d(2027, 1, 1)


@pytest.fixture
def contas(usuario, hoje):
    """Corrente com R$ 1.000,00 hoje (20/11/2026)."""
    c = type("Contas", (), {})()
    c.corrente = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=100_000)
    c.gasto = CategoriaFactory(usuario=usuario, nome="Mercado")
    c.receita = CategoriaFactory(usuario=usuario, nome="Salário", tipo="receita")
    return c


def lancar(usuario, conta, valor, data, tipo="saida", **extra):
    return criar_transacao(
        usuario,
        conta=conta,
        data=data,
        descricao=extra.pop("descricao", "Lançamento"),
        valor_centavos=valor,
        tipo=tipo,
        **extra,
    )


def planejamento(usuario, mes, hoje):
    de, ate = janela_para(mes, hoje)
    return Planejamento(usuario, hoje, de, ate)


def fim(usuario, mes, hoje):
    return services.resumo(usuario, mes, hoje=hoje)["fim_do_mes"]


# --- agendadas -------------------------------------------------------------------------


def test_agendada_nao_mexe_no_saldo_de_hoje_mas_entra_na_previsao(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 30_000, d(2026, 11, 25), categoria=contas.gasto)
    assert saldos.saldo_hoje(contas.corrente, hoje) == 100_000
    r = services.resumo(usuario, NOV, hoje=hoje)
    assert r["saldo_atual"] == 100_000
    assert r["saldo_previsto_fim_mes"] == 70_000
    # No dia, passa a contar no saldo.
    assert saldos.saldo_hoje(contas.corrente, d(2026, 11, 25)) == 70_000


def test_caso_real_dezembro_com_receitas_e_despesas_lancadas(usuario, contas, hoje):
    """O exemplo do uso real: saldo baixo hoje e dezembro planejado com antecedência."""
    contas.corrente.saldo_inicial_centavos = 5
    contas.corrente.save()
    lancar(usuario, contas.corrente, 250_000, d(2026, 12, 5), "entrada", categoria=contas.receita)
    lancar(usuario, contas.corrente, 50_500, d(2026, 12, 10), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 20_000, d(2026, 12, 15), categoria=contas.gasto)
    detalhe = fim(usuario, DEZ, hoje)
    assert detalhe["saldo_inicio"] == 5
    assert (detalhe["receitas"], detalhe["contas_e_gastos"]) == (250_000, 70_500)
    assert detalhe["saldo_fim"] == 5 + 250_000 - 70_500
    assert detalhe["a_pagar"] == 70_500  # não é "tudo pago"
    assert services.resumo(usuario, NOV, hoje=hoje)["saldo_atual"] == 5


def test_acumula_os_meses_do_meio(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 10_000, d(2026, 11, 28), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 20_000, d(2026, 12, 3), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 5_000, d(2027, 1, 3), categoria=contas.gasto)
    assert fim(usuario, NOV, hoje)["saldo_fim"] == 90_000
    dezembro = fim(usuario, DEZ, hoje)
    assert (dezembro["saldo_inicio"], dezembro["saldo_fim"]) == (90_000, 70_000)
    r = services.resumo(usuario, NOV, hoje=hoje)
    assert [(m["mes"], m["saldo_fim"]) for m in r["proximos_meses"]] == [
        (DEZ, 70_000),
        (JAN, 65_000),
        (d(2027, 2, 1), 65_000),
    ]


def test_informar_o_saldo_mantem_as_agendadas_de_fora(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 10_000, d(2026, 11, 10), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 30_000, d(2026, 11, 25), categoria=contas.gasto)
    saldos.ajustar_saldo(contas.corrente, 200_000, hoje)
    contas.corrente.refresh_from_db()
    assert saldos.saldo_hoje(contas.corrente, hoje) == 200_000
    assert fim(usuario, NOV, hoje)["saldo_fim"] == 170_000


# --- ocorrências -----------------------------------------------------------------------


def test_sem_contagem_dupla_ocorrencia_casada_com_agendada(usuario, contas, hoje):
    salario = RecorrenciaFactory(
        usuario=usuario,
        tipo="receita",
        categoria=contas.receita,
        valor_previsto_centavos=250_000,
        dia_do_mes=5,
        inicio=NOV,
    )
    sincronizar_recorrencia(salario, hoje=hoje)
    # A agendada de dezembro gera o mês (que ainda não existia) e quita a ocorrência.
    lancar(usuario, contas.corrente, 250_000, d(2026, 12, 5), "entrada", categoria=contas.receita)
    ocorrencia = Ocorrencia.objects.get(recorrencia=salario, mes_referencia=DEZ)
    assert ocorrencia.status == Ocorrencia.Status.PAGA
    detalhe = fim(usuario, DEZ, hoje)
    # Novembro (5/11) segue previsto e não recebido: atrasado do mês atual, conta em novembro.
    assert detalhe["saldo_inicio"] == 100_000 + 250_000
    assert detalhe["receitas"] == 250_000  # uma vez só
    assert detalhe["saldo_fim"] == 100_000 + 250_000 + 250_000


def test_atrasadas_de_meses_anteriores_entram_destacadas(usuario, contas, hoje):
    luz = RecorrenciaFactory(usuario=usuario, valor_previsto_centavos=15_000, inicio=d(2026, 9, 1))
    freela = RecorrenciaFactory(
        usuario=usuario,
        tipo="receita",
        categoria=contas.receita,
        valor_previsto_centavos=40_000,
        inicio=d(2026, 9, 1),
    )
    Recorrencia.objects.filter(pk__in=[luz.pk, freela.pk]).update(
        criado_em=datetime.datetime(2026, 9, 1, 12, tzinfo=datetime.UTC)
    )
    OcorrenciaFactory(recorrencia=luz, mes_referencia=d(2026, 10, 1))  # atrasada
    OcorrenciaFactory(recorrencia=freela, mes_referencia=d(2026, 10, 1))  # não recebida
    OcorrenciaFactory(recorrencia=luz, mes_referencia=NOV)
    detalhe = fim(usuario, NOV, hoje)
    assert (detalhe["atrasadas_contas"], detalhe["atrasadas_receitas"]) == (15_000, 40_000)
    # As do próprio mês (a de novembro do freela é gerada ao preparar o mês).
    assert (detalhe["contas_e_gastos"], detalhe["receitas"]) == (15_000, 40_000)
    assert detalhe["saldo_fim"] == 100_000 - 15_000 + 40_000 - 15_000 + 40_000
    # Em dezembro, as atrasadas já estão no saldo do início (não aparecem de novo).
    dezembro = fim(usuario, DEZ, hoje)
    assert (dezembro["atrasadas_contas"], dezembro["atrasadas_receitas"]) == (0, 0)
    assert dezembro["saldo_inicio"] == detalhe["saldo_fim"]


def test_meses_antes_do_cadastro_da_recorrencia_sao_historico(usuario, contas, hoje):
    """Ocorrências geradas para meses antigos (consulta de um mês antigo, início no passado)
    não viram "atrasadas": provavelmente já foram pagas antes de o app existir."""
    aluguel = RecorrenciaFactory(usuario=usuario, valor_previsto_centavos=80_000)
    OcorrenciaFactory(recorrencia=aluguel, mes_referencia=d(2026, 6, 1))
    assert fim(usuario, NOV, hoje)["atrasadas_contas"] == 0


# --- cartão ----------------------------------------------------------------------------


@pytest.fixture
def cartao(usuario):
    """Fecha dia 5 e vence dia 15. Sem dívida antes das compras."""
    return ContaFinanceiraFactory(
        usuario=usuario,
        nome="Visa",
        tipo="cartao_credito",
        saldo_centavos=0,
        dia_fechamento=5,
        dia_vencimento=15,
    )


def test_cartao_sai_da_conta_no_vencimento_da_fatura(usuario, contas, cartao, hoje):
    lancar(usuario, cartao, 20_000, d(2026, 11, 10), categoria=contas.gasto)  # fatura 15/12
    lancar(usuario, cartao, 5_000, d(2026, 12, 7), categoria=contas.gasto)  # fatura 15/01
    # Gastos no cartão não tiram dinheiro da corrente hoje nem em novembro.
    assert services.resumo(usuario, NOV, hoje=hoje)["saldo_atual"] == 100_000
    assert fim(usuario, NOV, hoje)["saldo_fim"] == 100_000
    dezembro = fim(usuario, DEZ, hoje)
    assert (dezembro["faturas"], dezembro["saldo_fim"]) == (20_000, 80_000)
    janeiro = fim(usuario, JAN, hoje)
    assert (janeiro["faturas"], janeiro["saldo_fim"]) == (5_000, 75_000)
    p = planejamento(usuario, NOV, hoje)
    assert [(f.vencimento, f.fechamento, f.valor_centavos) for f in p.faturas[:2]] == [
        (d(2026, 12, 15), d(2026, 12, 5), 20_000),
        (d(2027, 1, 15), d(2027, 1, 5), 5_000),
    ]


def test_fatura_fechada_ainda_nao_paga_vence_neste_mes(usuario, contas, cartao, hoje):
    """Hoje é 20/11: a fatura que fechou em 05/11 já venceu (15/11) e conta como paga; uma
    compra de 03/11 entrou nela. Com fechamento 18 e vencimento 28, a fatura fechou e vence
    ainda em novembro."""
    cartao.dia_fechamento, cartao.dia_vencimento = 18, 28
    cartao.save()
    lancar(usuario, cartao, 12_000, d(2026, 11, 16), categoria=contas.gasto)
    p = planejamento(usuario, NOV, hoje)
    [fatura] = [f for f in p.faturas if f.vencimento == d(2026, 11, 28)]
    assert (fatura.valor_centavos, fatura.fechada) == (12_000, True)
    assert fim(usuario, NOV, hoje)["saldo_fim"] == 88_000


def test_pagar_fatura_agendado_nao_conta_duas_vezes(usuario, contas, cartao, hoje):
    lancar(usuario, cartao, 20_000, d(2026, 11, 10), categoria=contas.gasto)
    criar_transferencia(
        usuario, origem=contas.corrente, destino=cartao, valor_centavos=20_000, data=d(2026, 12, 12)
    )
    dezembro = fim(usuario, DEZ, hoje)
    assert dezembro["faturas"] == 20_000  # o pagamento agendado, e a fatura projetada zera
    assert dezembro["saldo_fim"] == 80_000


def test_pagamento_parcial_deixa_o_resto_no_vencimento(usuario, contas, cartao, hoje):
    lancar(usuario, cartao, 20_000, d(2026, 11, 10), categoria=contas.gasto)
    criar_transferencia(
        usuario, origem=contas.corrente, destino=cartao, valor_centavos=15_000, data=d(2026, 12, 8)
    )
    p = planejamento(usuario, NOV, hoje)
    assert p.proxima_fatura(cartao.pk).valor_centavos == 5_000
    assert fim(usuario, DEZ, hoje)["saldo_fim"] == 80_000


def test_divida_em_aberto_informada_no_cadastro_entra_na_proxima_fatura(usuario, contas, hoje):
    ContaFinanceiraFactory(
        usuario=usuario,
        tipo="cartao_credito",
        saldo_centavos=-45_000,
        dia_fechamento=1,
        dia_vencimento=10,
    )
    dezembro = fim(usuario, DEZ, hoje)
    assert (dezembro["faturas"], dezembro["saldo_fim"]) == (45_000, 55_000)


def test_cartao_sem_os_dias_usa_o_mes_civil(usuario, contas, hoje):
    sem_dias = ContaFinanceiraFactory(usuario=usuario, tipo="cartao_credito", saldo_centavos=0)
    lancar(usuario, sem_dias, 10_000, d(2026, 11, 3), categoria=contas.gasto)
    lancar(usuario, sem_dias, 7_000, d(2026, 12, 3), categoria=contas.gasto)
    assert fim(usuario, NOV, hoje)["faturas"] == 10_000
    assert fim(usuario, DEZ, hoje)["faturas"] == 7_000


# --- mês passado e "tudo pago" ---------------------------------------------------------


def test_mes_passado_mostra_o_saldo_real_no_fim_do_mes(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 10_000, d(2026, 10, 10), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 3_000, d(2026, 11, 5), categoria=contas.gasto)
    r = services.resumo(usuario, d(2026, 10, 1), hoje=hoje)
    assert r["fim_do_mes"]["tipo"] == "real"
    assert r["saldo_previsto_fim_mes"] == 90_000
    assert r["fim_do_mes"]["saldo_inicio"] == 100_000
    assert r["fim_do_mes"]["a_pagar"] == 0
    assert fim(usuario, NOV, hoje)["saldo_inicio"] == 90_000


def test_tudo_pago_so_sem_nada_previsto(usuario, contas, cartao, hoje):
    assert fim(usuario, NOV, hoje)["a_pagar"] == 0
    agendada = lancar(usuario, contas.corrente, 1_000, d(2026, 11, 29), categoria=contas.gasto)
    assert fim(usuario, NOV, hoje)["a_pagar"] == 1_000
    agendada.delete()
    cartao.dia_fechamento, cartao.dia_vencimento = 18, 28
    cartao.save()
    lancar(usuario, cartao, 2_000, d(2026, 11, 17), categoria=contas.gasto)
    assert fim(usuario, NOV, hoje)["a_pagar"] == 2_000  # a fatura que vence dia 28


@pytest.mark.parametrize("mes", [d(2026, 10, 1), NOV, DEZ, JAN])
def test_detalhamento_sempre_fecha_com_o_saldo_do_fim(usuario, contas, cartao, hoje, mes):
    poupanca = ContaFinanceiraFactory(usuario=usuario, tipo="poupanca", saldo_centavos=5_000)
    lancar(usuario, contas.corrente, 10_000, d(2026, 10, 10), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 70_000, d(2026, 11, 5), "entrada", categoria=contas.receita)
    lancar(usuario, cartao, 20_000, d(2026, 11, 10), categoria=contas.gasto)
    lancar(usuario, contas.corrente, 4_000, d(2026, 12, 20), ignorada=True)
    criar_transferencia(
        usuario, origem=contas.corrente, destino=poupanca, valor_centavos=3_000, data=d(2026, 12, 2)
    )
    criar_transferencia(
        usuario, origem=contas.corrente, destino=cartao, valor_centavos=8_000, data=d(2026, 11, 22)
    )
    OcorrenciaFactory(
        recorrencia=RecorrenciaFactory(usuario=usuario, valor_previsto_centavos=9_000),
        mes_referencia=NOV,
    )
    assert planejamento(usuario, mes, hoje).soma_conferida(mes)


def test_fim_do_mes_lista_o_que_entrou_no_calculo(usuario, contas, cartao, hoje):
    lancar(usuario, contas.corrente, 3_000, d(2026, 11, 26), categoria=contas.gasto)
    lancar(usuario, cartao, 20_000, d(2026, 10, 10), categoria=contas.gasto)
    cartao.dia_fechamento, cartao.dia_vencimento = 18, 28
    cartao.save()
    luz = RecorrenciaFactory(usuario=usuario, valor_previsto_centavos=15_000, nome="Luz")
    OcorrenciaFactory(recorrencia=luz, mes_referencia=NOV)
    dados = services.fim_do_mes(usuario, NOV, hoje=hoje)
    assert [a["valor_centavos"] for a in dados["agendadas"]] == [3_000]
    assert [(o["nome"], o["atrasada_de_mes_anterior"]) for o in dados["ocorrencias"]] == [
        ("Luz", False)
    ]
    assert [(f["vencimento"], f["valor_centavos"]) for f in dados["faturas"]] == [
        (d(2026, 11, 28), 20_000)
    ]
    passado = services.fim_do_mes(usuario, d(2026, 10, 1), hoje=hoje)
    assert passado["agendadas"] == passado["ocorrencias"] == passado["faturas"] == []
