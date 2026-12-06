"""Posição do mês ("quanto posso gastar de verdade"): saldo atual, comprometido,
disponível, a receber e fim do mês projetado, com as invariantes do CLAUDE.md."""

import datetime

import pytest
from django.utils import timezone

from apps.dashboard import services
from apps.financas.models import Ocorrencia, Recorrencia
from apps.financas.services import casamento, saldos
from apps.financas.services.transacoes import criar_transacao
from apps.financas.services.transferencias import criar_transferencia
from apps.financas.tests.factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    RecorrenciaFactory,
)

pytestmark = pytest.mark.django_db
d = datetime.date
NOV, DEZ, OUT = d(2026, 11, 1), d(2026, 12, 1), d(2026, 10, 1)
HOJE = d(2026, 11, 20)


@pytest.fixture
def contas(usuario, hoje):
    """Corrente com R$ 1.000,00 hoje (20/11/2026)."""
    c = type("Contas", (), {})()
    c.corrente = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=100_000)
    c.gasto = CategoriaFactory(usuario=usuario, nome="Mercado")
    c.lazer = CategoriaFactory(usuario=usuario, nome="Lazer")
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


def posicao(usuario, mes=NOV, hoje=HOJE):
    p = services.resumo(usuario, mes, hoje=hoje)["posicao"]
    if p["tipo"] != "passado":
        base = p["saldo_atual"] if p["tipo"] == "atual" else p["saldo_inicio"]
        # Fecha sempre: base - comprometido + a receber + outros = fim do mês projetado.
        assert (
            base - p["comprometido_total"] + p["a_receber"] + p["outros"]
            == p["fim_do_mes_projetado"]
        )
        assert p["comprometido_total"] == sum(p["comprometido"].values())
    return p


def conta_fixa(usuario, nome, valor, dia, categoria, tipo=Recorrencia.Tipo.CONTA, **extra):
    from apps.financas.services.ocorrencias import sincronizar_recorrencia

    recorrencia = RecorrenciaFactory(
        usuario=usuario,
        nome=nome,
        tipo=tipo,
        valor_previsto_centavos=valor,
        dia_do_mes=dia,
        categoria=categoria,
        **extra,
    )
    sincronizar_recorrencia(recorrencia, hoje=d(2026, 11, 20))
    return recorrencia


def ocorrencia_de(recorrencia, mes=NOV):
    return Ocorrencia.objects.get(recorrencia=recorrencia, mes_referencia=mes)


# --- definições ------------------------------------------------------------------------


def test_disponivel_e_saldo_menos_comprometido(usuario, contas, hoje):
    conta_fixa(usuario, "Lazer", 40_000, 28, contas.lazer)
    conta_fixa(usuario, "Salário", 250_000, 30, contas.receita, tipo=Recorrencia.Tipo.RECEITA)
    lancar(usuario, contas.corrente, 5_000, d(2026, 11, 25), categoria=contas.gasto)
    p = posicao(usuario)
    assert p["tipo"] == "atual"
    assert p["saldo_atual"] == 100_000
    assert p["comprometido"] == {
        "contas_do_mes": 40_000,
        "atrasadas": 0,
        "gastos_futuros": 5_000,
        "faturas": 0,
    }
    assert p["disponivel"] == 100_000 - 45_000
    assert p["a_receber"] == 250_000
    assert p["outros"] == 0
    assert p["fim_do_mes_projetado"] == 55_000 + 250_000


def test_cartao_nao_entra_no_saldo_e_a_fatura_do_mes_entra_no_comprometido(usuario, contas, hoje):
    cartao = ContaFinanceiraFactory(
        usuario=usuario,
        tipo="cartao_credito",
        saldo_centavos=0,
        dia_fechamento=20,
        dia_vencimento=28,
    )
    lancar(usuario, cartao, 12_000, d(2026, 11, 15), categoria=contas.gasto)
    p = posicao(usuario)
    assert p["saldo_atual"] == 100_000
    assert p["comprometido"]["faturas"] == 12_000
    assert p["disponivel"] == 88_000


def test_fatura_que_vence_no_mes_seguinte_nao_entra(usuario, contas, hoje):
    cartao = ContaFinanceiraFactory(
        usuario=usuario,
        tipo="cartao_credito",
        saldo_centavos=0,
        dia_fechamento=1,
        dia_vencimento=10,
    )
    lancar(usuario, cartao, 12_000, d(2026, 11, 15), categoria=contas.gasto)
    assert posicao(usuario)["comprometido"]["faturas"] == 0
    assert posicao(usuario, DEZ)["comprometido"]["faturas"] == 12_000


def test_atrasadas_so_a_partir_do_mes_de_cadastro(usuario, contas, hoje):
    # Cadastrada em outubro: a de outubro atrasada entra; a de setembro é histórico.
    conta_fixa(
        usuario,
        "Internet",
        10_000,
        10,
        contas.gasto,
        inicio=d(2026, 9, 1),
        cadastrada_em=timezone.make_aware(datetime.datetime(2026, 10, 5)),
    )
    from apps.financas.services.casamento import preparar_meses

    preparar_meses(usuario, [d(2026, 9, 1), OUT])
    p = posicao(usuario)
    assert p["comprometido"]["atrasadas"] == 10_000  # outubro
    assert p["comprometido"]["contas_do_mes"] == 10_000  # novembro


def test_transferencia_agendada_entre_contas_proprias_nao_reserva(usuario, contas, hoje):
    poupanca = ContaFinanceiraFactory(usuario=usuario, tipo="poupanca", saldo_centavos=0)
    criar_transferencia(
        usuario,
        origem=contas.corrente,
        destino=poupanca,
        valor_centavos=30_000,
        data=d(2026, 11, 25),
        descricao="Guardar",
    )
    p = posicao(usuario)
    assert p["comprometido_total"] == 0
    assert p["a_receber"] == 0
    assert p["disponivel"] == 100_000


# --- invariantes -----------------------------------------------------------------------


def test_pagar_conta_pendente_nao_muda_o_disponivel(usuario, contas, hoje):
    lazer = conta_fixa(usuario, "Lazer", 40_000, 28, contas.lazer)
    antes = posicao(usuario)
    pagamento = lancar(usuario, contas.corrente, 40_000, hoje, categoria=contas.lazer)
    casamento.marcar_paga(ocorrencia_de(lazer), pagamento)
    depois = posicao(usuario)
    assert depois["saldo_atual"] == antes["saldo_atual"] - 40_000
    assert depois["comprometido_total"] == antes["comprometido_total"] - 40_000
    assert depois["disponivel"] == antes["disponivel"]
    assert depois["fim_do_mes_projetado"] == antes["fim_do_mes_projetado"]


def test_so_marcar_como_paga_sobe_o_disponivel(usuario, contas, hoje):
    """Exceção documentada: sem lançar o pagamento, o saldo não muda."""
    lazer = conta_fixa(usuario, "Lazer", 40_000, 28, contas.lazer)
    antes = posicao(usuario)
    casamento.marcar_paga(ocorrencia_de(lazer))
    depois = posicao(usuario)
    assert depois["saldo_atual"] == antes["saldo_atual"]
    assert depois["disponivel"] == antes["disponivel"] + 40_000


def test_despesa_avulsa_realizada_reduz_saldo_e_disponivel(usuario, contas, hoje):
    antes = posicao(usuario)
    lancar(usuario, contas.corrente, 7_500, hoje, categoria=contas.gasto)
    depois = posicao(usuario)
    assert depois["saldo_atual"] == antes["saldo_atual"] - 7_500
    assert depois["disponivel"] == antes["disponivel"] - 7_500


def test_receita_realizada_aumenta_saldo_e_disponivel(usuario, contas, hoje):
    antes = posicao(usuario)
    lancar(usuario, contas.corrente, 20_000, hoje, tipo="entrada", categoria=contas.receita)
    depois = posicao(usuario)
    assert depois["saldo_atual"] == antes["saldo_atual"] + 20_000
    assert depois["disponivel"] == antes["disponivel"] + 20_000


def test_receita_planejada_so_muda_o_fim_do_mes_ate_entrar(usuario, contas, hoje):
    antes = posicao(usuario)
    salario = conta_fixa(
        usuario, "Salário", 250_000, 30, contas.receita, tipo=Recorrencia.Tipo.RECEITA
    )
    planejada = posicao(usuario)
    assert planejada["disponivel"] == antes["disponivel"]
    assert planejada["fim_do_mes_projetado"] == antes["fim_do_mes_projetado"] + 250_000
    recebido = lancar(
        usuario, contas.corrente, 250_000, hoje, tipo="entrada", categoria=contas.receita
    )
    casamento.marcar_paga(ocorrencia_de(salario), recebido)
    recebida = posicao(usuario)
    assert recebida["saldo_atual"] == antes["saldo_atual"] + 250_000
    assert recebida["disponivel"] == antes["disponivel"] + 250_000
    assert recebida["a_receber"] == 0
    assert recebida["fim_do_mes_projetado"] == planejada["fim_do_mes_projetado"]


def test_nada_realizado_conta_de_novo_como_previsto(usuario, contas, hoje):
    """Uma conta fixa paga por uma transação (casada sozinha) sai do comprometido."""
    conta_fixa(usuario, "Lazer", 40_000, 20, contas.lazer)
    lancar(usuario, contas.corrente, 40_000, hoje, categoria=contas.lazer, descricao="Lazer")
    p = posicao(usuario)
    assert p["comprometido_total"] == 0
    assert p["disponivel"] == 60_000


# --- meses passado e futuro -------------------------------------------------------------


def test_mes_passado_so_realizado(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 10_000, d(2026, 10, 10), categoria=contas.gasto)
    conta_fixa(usuario, "Lazer", 40_000, 28, contas.lazer)
    p = posicao(usuario, OUT)
    assert p["tipo"] == "passado"
    assert (p["comprometido_total"], p["a_receber"], p["disponivel"]) == (0, 0, None)
    assert p["fim_do_mes_projetado"] == saldos.saldo_hoje(contas.corrente, d(2026, 10, 31))


def test_mes_futuro_encadeia_a_partir_do_fim_projetado(usuario, contas, hoje):
    conta_fixa(usuario, "Lazer", 40_000, 28, contas.lazer)
    conta_fixa(usuario, "Salário", 250_000, 5, contas.receita, tipo=Recorrencia.Tipo.RECEITA)
    novembro = posicao(usuario)
    dezembro = posicao(usuario, DEZ)
    assert dezembro["tipo"] == "futuro"
    assert dezembro["disponivel"] is None
    assert dezembro["saldo_inicio"] == novembro["fim_do_mes_projetado"]
    assert dezembro["comprometido"]["contas_do_mes"] == 40_000
    assert dezembro["comprometido"]["atrasadas"] == 0
    assert dezembro["a_receber"] == 250_000


# --- âncora com data e caso real ---------------------------------------------------------


def test_caso_real_ajuste_para_1300(usuario, hoje):
    """Âncora antiga R$ 0,05 (sem data), lançamentos retroativos de outubro e novembro e
    R$ 400 de Lazer pendente. Depois de ajustar para R$ 1.300,00: saldo atual 1.300,
    comprometido 400 e disponível 900."""
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_inicial_centavos=5)
    gasto = CategoriaFactory(usuario=usuario, nome="Mercado")
    lazer = CategoriaFactory(usuario=usuario, nome="Lazer")
    receita = CategoriaFactory(usuario=usuario, nome="Salário", tipo="receita")
    lancar(usuario, conta, 112_302, d(2026, 10, 20), categoria=gasto)
    lancar(usuario, conta, 250_000, d(2026, 11, 5), tipo="entrada", categoria=receita)
    lancar(usuario, conta, 137_698, d(2026, 11, 12), categoria=gasto)
    conta_fixa(usuario, "Lazer", 40_000, 28, lazer)
    assert posicao(usuario)["saldo_atual"] == 5  # o problema: o R$ 0,05

    saldos.ajustar_saldo(conta, 130_000, hoje)
    p = posicao(usuario)
    assert p["saldo_atual"] == 130_000
    assert p["comprometido_total"] == 40_000
    assert p["disponivel"] == 90_000
    assert p["fim_do_mes_projetado"] == p["disponivel"] + p["a_receber"]
    # O início de novembro foi reconstruído para trás a partir do ajuste: avisado.
    assert p["inicio_estimado_ate"] == hoje


def test_lancamento_retroativo_nao_muda_o_saldo_de_hoje_e_o_de_hoje_muda(usuario, contas, hoje):
    saldos.ajustar_saldo(contas.corrente, 130_000, hoje)
    lancar(usuario, contas.corrente, 9_000, d(2026, 11, 3), categoria=contas.gasto)
    assert posicao(usuario)["saldo_atual"] == 130_000
    lancar(usuario, contas.corrente, 1_000, hoje, categoria=contas.gasto)  # depois do ajuste
    assert posicao(usuario)["saldo_atual"] == 129_000


def test_ajuste_absorve_os_lancamentos_de_hoje_ja_feitos(usuario, contas, hoje):
    lancar(usuario, contas.corrente, 2_000, hoje, categoria=contas.gasto)
    saldos.ajustar_saldo(contas.corrente, 50_000, hoje)
    contas.corrente.refresh_from_db()
    assert contas.corrente.data_ancora == hoje
    assert contas.corrente.saldo_inicial_centavos == 52_000  # início do dia
    assert posicao(usuario)["saldo_atual"] == 50_000


def test_fuso_22h30_de_brasilia_ainda_e_o_mesmo_dia(usuario, monkeypatch):
    """06/12/2026 22:30 em Brasília = 07/12 01:30 UTC: "hoje" é dia 6."""
    agora = datetime.datetime(2026, 12, 7, 1, 30, tzinfo=datetime.UTC)
    monkeypatch.setattr("django.utils.timezone.now", lambda: agora)
    assert timezone.localdate() == d(2026, 12, 6)
    conta = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=10_000)
    gasto = CategoriaFactory(usuario=usuario)
    lancar(usuario, conta, 1_000, d(2026, 12, 6), categoria=gasto)
    lancar(usuario, conta, 3_000, d(2026, 12, 7), categoria=gasto)
    p = services.resumo(usuario, DEZ)["posicao"]
    assert p["saldo_atual"] == 9_000  # o de amanhã ainda é agendado
    assert p["comprometido"]["gastos_futuros"] == 3_000
    assert p["disponivel"] == 6_000


# --- conta desativada --------------------------------------------------------------------


def test_conta_desativada_fica_de_fora_e_gera_alerta(usuario, contas, hoje):
    antiga = ContaFinanceiraFactory(usuario=usuario, nome="Antiga", saldo_centavos=50_000)
    lancar(usuario, antiga, 1_000, d(2026, 11, 2), categoria=contas.gasto)
    antiga.ativa = False
    antiga.save()
    resumo = services.resumo(usuario, NOV, hoje=hoje)
    assert resumo["posicao"]["saldo_atual"] == 100_000
    [alerta] = [a for a in resumo["alertas"] if a["tipo"] == "lancamento_em_conta_inativa"]
    assert alerta["conta"] == antiga.pk
    assert "Antiga" in alerta["mensagem"] and "02/11" in alerta["mensagem"]


def test_conta_desativada_sem_lancamento_recente_nao_alerta(usuario, contas, hoje):
    antiga = ContaFinanceiraFactory(usuario=usuario, saldo_centavos=50_000, ativa=False)
    lancar(usuario, antiga, 1_000, d(2026, 10, 1), categoria=contas.gasto)  # 50 dias antes
    alertas = services.resumo(usuario, NOV, hoje=hoje)["alertas"]
    assert not [a for a in alertas if a["tipo"] == "lancamento_em_conta_inativa"]
