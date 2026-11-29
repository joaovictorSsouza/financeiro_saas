import datetime

import pytest
from django.utils import timezone

from apps.bancos.models import ConexaoPluggy, MapeamentoCategoriaPluggy, SincronizacaoLog
from apps.bancos.pluggy import ErroPluggy, NaoEncontrado, SegredoExpirado
from apps.bancos.services.sincronizar import (
    SincronizacaoEmAndamento,
    remover_transacoes,
    sincronizar_conexao,
)
from apps.financas.models import ContaFinanceira, Ocorrencia, Transacao
from apps.financas.services.categorias import criar_categorias_padrao
from apps.financas.services.transacoes import atualizar_transacao
from apps.financas.tests.factories import (
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    RecorrenciaFactory,
    RegraCategoriaFactory,
    TransacaoFactory,
)

from .dados import CARTAO, CORRENTE, FakeCliente, transacoes
from .factories import ConexaoPluggyFactory

pytestmark = pytest.mark.django_db
d = datetime.date


@pytest.fixture
def conexao(usuario):
    usuario.pode_conectar_banco = True
    usuario.save()
    criar_categorias_padrao(usuario)
    return ConexaoPluggyFactory(usuario=usuario, instituicao="", status="")


def sincronizar(conexao, fake):
    conexao.refresh_from_db()
    return sincronizar_conexao(conexao, motivo="manual", cliente=fake)


def tx(pluggy_id) -> Transacao:
    return Transacao.objects.get(pluggy_transaction_id=pluggy_id)


# --- Criação ---------------------------------------------------------------------------


def test_cria_contas_com_tipo_saldo_e_limite(conexao, fake, hoje):
    log = sincronizar(conexao, fake)
    assert log.resultado == SincronizacaoLog.Resultado.SUCESSO
    corrente = ContaFinanceira.objects.get(pluggy_account_id=CORRENTE)
    cartao = ContaFinanceira.objects.get(pluggy_account_id=CARTAO)
    assert (corrente.tipo, corrente.saldo_centavos, corrente.limite_centavos) == (
        "corrente",
        152_035,
        None,
    )
    assert corrente.nome == "Conta Corrente Exemplo"  # marketingName
    # Cartão: balance (valor usado) vira saldo negativo; limite em centavos.
    assert (cartao.tipo, cartao.saldo_centavos, cartao.limite_centavos) == (
        "cartao_credito",
        -83_010,
        500_000,
    )
    assert {corrente.conexao_pluggy_id, cartao.conexao_pluggy_id} == {conexao.pk}
    assert not corrente.manual
    assert log.contas_atualizadas == 2


def test_atualiza_status_da_conexao(conexao, fake, hoje):
    sincronizar(conexao, fake)
    conexao.refresh_from_db()
    assert conexao.instituicao == "Meu Pluggy"
    assert (conexao.status, conexao.status_execucao) == ("UPDATED", "SUCCESS")
    assert conexao.consentimento_expira_em.year == 2027
    assert conexao.ultima_sincronizacao is not None
    assert conexao.sincronizando_desde is None


def test_sinais_da_corrente_e_do_cartao(conexao, fake, hoje):
    sincronizar(conexao, fake)
    # Corrente: o `type` decide.
    assert (tx("tx-c-001").tipo, tx("tx-c-001").valor_centavos) == ("saida", 21_245)
    assert (tx("tx-c-002").tipo, tx("tx-c-002").valor_centavos) == ("entrada", 248_226)
    # Cartão: o sinal decide (o `type` CREDIT de um gasto positivo é ignorado).
    assert (tx("tx-k-001").tipo, tx("tx-k-001").valor_centavos) == ("saida", 15_920)
    assert (tx("tx-k-002").tipo, tx("tx-k-002").valor_centavos) == ("entrada", 65_000)
    estorno = tx("tx-k-003")
    assert estorno.tipo == "entrada"
    assert estorno.estorno  # entrada com categoria de gasto (Compras)
    # Compra internacional: valor na moeda da conta.
    assert tx("tx-k-004").valor_centavos == 5_543
    assert all(t.valor_centavos > 0 for t in Transacao.objects.all())


def test_campos_importados(conexao, fake, hoje):
    sincronizar(conexao, fake)
    mercado = tx("tx-c-001")
    assert mercado.origem == "banco"
    assert mercado.data == d(2026, 11, 10)
    assert mercado.descricao == "Supermercado Exemplo"
    assert mercado.descricao_original == "COMPRA CARTAO DEB SUPERMERCADO EXEMPLO"
    assert mercado.pluggy_categoria_id == "07010000"
    assert not mercado.categoria_definida_manualmente
    # Com horário, a data vai para o fuso de São Paulo (14:30 UTC = 11:30 em SP).
    assert tx("tx-c-005").data == d(2026, 11, 18)
    assert tx("tx-c-005").descricao_original == "Uber"


def test_pendentes_guardam_o_status(conexao, fake, hoje):
    sincronizar(conexao, fake)
    assert tx("tx-c-005").status == Transacao.Status.PENDENTE
    assert tx("tx-k-004").status == Transacao.Status.PENDENTE
    assert tx("tx-c-001").status == Transacao.Status.POSTADA


def test_parcelas(conexao, fake, hoje):
    sincronizar(conexao, fake)
    assert (tx("tx-k-001").parcela_atual, tx("tx-k-001").total_parcelas) == (3, 10)
    assert (tx("tx-k-004").parcela_atual, tx("tx-k-004").total_parcelas) == (1, 1)
    assert tx("tx-c-001").parcela_atual is None


def test_ignoradas_automaticas(conexao, fake, hoje):
    sincronizar(conexao, fake)
    assert tx("tx-c-003").ignorada  # pagamento de fatura na corrente
    assert tx("tx-c-004").ignorada  # transferência para o mesmo titular
    assert tx("tx-k-002").ignorada  # pagamento recebido no cartão
    assert not tx("tx-c-001").ignorada
    assert not tx("tx-k-003").ignorada  # estorno não é ignorado
    assert not any(t.ignorada_definida_manualmente for t in Transacao.objects.all())


def test_categorias_pelo_mapeamento_padrao(conexao, fake, usuario, hoje):
    sincronizar(conexao, fake)
    nomes = {
        pid: (tx(pid).categoria.nome if tx(pid).categoria else None)
        for pid in ("tx-c-001", "tx-c-002", "tx-c-005", "tx-k-001", "tx-k-004", "tx-c-003")
    }
    assert nomes == {
        "tx-c-001": "Mercado",
        "tx-c-002": "Salário",
        "tx-c-005": "Transporte",
        "tx-k-001": "Compras",
        "tx-k-004": "Assinaturas",
        "tx-c-003": None,  # pagamento de fatura não tem mapeamento
    }
    mapeamentos = MapeamentoCategoriaPluggy.objects.filter(usuario=usuario)
    assert mapeamentos.filter(padrao=True).count() == mapeamentos.count() > 0
    sem_categoria = mapeamentos.get(categoria_pluggy_id="05100000")
    assert sem_categoria.categoria is None
    assert sem_categoria.categoria_pluggy_nome == "Credit card payment"


def test_regra_do_usuario_vence_o_mapeamento(conexao, fake, usuario, hoje):
    regra = RegraCategoriaFactory(usuario=usuario, valor="supermercado exemplo")
    sincronizar(conexao, fake)
    assert tx("tx-c-001").categoria == regra.categoria
    assert not tx("tx-c-001").categoria_definida_manualmente


def test_mapeamento_do_usuario_e_usado(conexao, fake, usuario, hoje):
    from apps.financas.tests.factories import CategoriaFactory

    propria = CategoriaFactory(usuario=usuario, nome="Uber e táxi")
    MapeamentoCategoriaPluggy.objects.create(
        usuario=usuario, categoria_pluggy_id="19050000", categoria=propria, padrao=False
    )
    sincronizar(conexao, fake)
    assert tx("tx-c-005").categoria == propria


def test_category_nulo_em_todas_funciona(conexao, usuario, hoje):
    """A categorização da Pluggy pode virar recurso pago: sem category, segue normal."""
    sem_categoria = {
        conta: [{**t, "category": None, "categoryId": None} for t in transacoes(conta)]
        for conta in (CORRENTE, CARTAO)
    }
    regra = RegraCategoriaFactory(usuario=usuario, valor="uber")
    fake = FakeCliente(transacoes_por_conta=sem_categoria)
    log = sincronizar(conexao, fake)
    assert log.resultado == "sucesso"
    assert log.transacoes_criadas == 9
    assert tx("tx-c-005").categoria == regra.categoria  # regras do usuário continuam
    sem = Transacao.objects.exclude(pk=tx("tx-c-005").pk)
    assert not sem.exclude(categoria=None).exists()
    assert not MapeamentoCategoriaPluggy.objects.exists()
    # Sem categoria só o operationType indica pagamento de fatura.
    assert tx("tx-k-002").ignorada
    assert not tx("tx-c-003").ignorada  # vira o alerta do dashboard


# --- Idempotência e atualização --------------------------------------------------------


def test_idempotente(conexao, fake, hoje):
    primeiro = sincronizar(conexao, fake)
    segundo = sincronizar(conexao, fake)
    assert primeiro.transacoes_criadas == 9
    assert (segundo.transacoes_criadas, segundo.transacoes_atualizadas) == (0, 0)
    assert segundo.transacoes_removidas == 0
    assert Transacao.objects.count() == 9
    assert ContaFinanceira.objects.count() == 2
    assert SincronizacaoLog.objects.count() == 2


def test_atualiza_transacoes_alteradas(conexao, fake, hoje):
    sincronizar(conexao, fake)
    uber = next(t for t in fake.transacoes[CORRENTE] if t["id"] == "tx-c-005")
    uber["status"] = "POSTED"
    uber["amount"] = "-25.10"
    log = sincronizar(conexao, fake)
    assert log.transacoes_atualizadas == 1
    t = tx("tx-c-005")
    assert (t.status, t.valor_centavos) == ("postada", 2_510)


def test_nunca_sobrescreve_escolhas_do_usuario(conexao, fake, usuario, hoje):
    from apps.financas.tests.factories import CategoriaFactory

    sincronizar(conexao, fake)
    lazer = CategoriaFactory(usuario=usuario, nome="Diversão")
    atualizar_transacao(
        tx("tx-c-001"), categoria=lazer, descricao="Mercado do mês", observacao="dividir"
    )
    atualizar_transacao(tx("tx-c-003"), ignorada=False)  # usuário desfez a ignorada
    for t in fake.transacoes[CORRENTE]:
        t["description"] = t["description"] + " (novo)"
        t["category"], t["categoryId"] = "Leisure", "13000000"

    sincronizar(conexao, fake)
    mercado = tx("tx-c-001")
    assert mercado.categoria == lazer
    assert mercado.categoria_definida_manualmente
    assert (mercado.descricao, mercado.observacao) == ("Mercado do mês", "dividir")
    fatura = tx("tx-c-003")
    assert fatura.ignorada is False
    assert fatura.ignorada_definida_manualmente


def test_transacao_dividida_mantem_valor_e_data(conexao, fake, hoje):
    from apps.financas.services.transacoes import dividir_transacao
    from apps.financas.tests.factories import CategoriaFactory

    sincronizar(conexao, fake)
    mercado = tx("tx-c-001")
    a, b = CategoriaFactory(usuario=mercado.usuario), CategoriaFactory(usuario=mercado.usuario)
    dividir_transacao(
        mercado,
        [{"categoria": a, "valor_centavos": 20_000}, {"categoria": b, "valor_centavos": 1_245}],
    )
    item = next(t for t in fake.transacoes[CORRENTE] if t["id"] == "tx-c-001")
    item["amount"] = "-999.99"
    item["descriptionRaw"] = "NOVA DESCRICAO"
    sincronizar(conexao, fake)
    mercado.refresh_from_db()
    assert mercado.valor_centavos == 21_245
    assert mercado.descricao_original == "NOVA DESCRICAO"
    assert mercado.partes.count() == 2


# --- Janela ------------------------------------------------------------------------------


def test_janela_primeira_vez_365_dias_depois_ultima_menos_7(conexao, fake, hoje, settings):
    sincronizar(conexao, fake)
    inicio = {c[1]: c[2] for c in fake.chamadas if c[0] == "iterar_transacoes"}
    assert inicio[CORRENTE] == hoje - datetime.timedelta(days=365)

    conexao.refresh_from_db()
    ultima = timezone.localdate(conexao.ultima_sincronizacao)
    fake.chamadas.clear()
    sincronizar(conexao, fake)
    inicio = {c[1]: c[2] for c in fake.chamadas if c[0] == "iterar_transacoes"}
    assert inicio[CORRENTE] == min(ultima, hoje) - datetime.timedelta(days=7)


def test_dias_da_primeira_sincronizacao_configuravel(conexao, fake, hoje, settings):
    settings.PLUGGY_DIAS_PRIMEIRA_SYNC = 90
    sincronizar(conexao, fake)
    inicio = {c[1]: c[2] for c in fake.chamadas if c[0] == "iterar_transacoes"}
    assert inicio[CARTAO] == hoje - datetime.timedelta(days=90)


# --- Falhas ------------------------------------------------------------------------------


def test_erro_numa_conta_nao_aborta_as_outras(conexao, fake, hoje):
    fake.erros_por_conta[CARTAO] = ErroPluggy("falhou", status=500)
    log = sincronizar(conexao, fake)
    assert log.resultado == SincronizacaoLog.Resultado.PARCIAL
    assert Transacao.objects.filter(conta__pluggy_account_id=CORRENTE).count() == 5
    assert not Transacao.objects.filter(conta__pluggy_account_id=CARTAO).exists()
    assert "ERRO_PLUGGY 500" in log.mensagem
    # Sem sucesso completo, a janela não avança.
    conexao.refresh_from_db()
    assert conexao.ultima_sincronizacao is None


def test_mensagem_do_log_sem_dados_sensiveis(conexao, fake, hoje):
    fake.erros_por_conta[CARTAO] = ErroPluggy("Supermercado 212,45", status=500)
    log = sincronizar(conexao, fake)
    assert "Supermercado" not in log.mensagem
    assert "212" not in log.mensagem


def test_client_secret_expirado(conexao, fake, hoje):
    fake.erro_item = SegredoExpirado("O client_secret da Pluggy venceu.", status=401)
    log = sincronizar(conexao, fake)
    assert log.resultado == SincronizacaoLog.Resultado.ERRO
    assert log.codigo_erro == "CLIENT_SECRET_EXPIRED"
    assert "venceu" in log.mensagem
    conexao.refresh_from_db()
    assert "venceu" in conexao.ultimo_erro
    assert fake.chamadas == [("obter_item", conexao.pluggy_item_id)]  # sem novas tentativas


def test_item_removido_na_pluggy_desativa_a_conexao(conexao, fake, hoje):
    fake.erro_item = NaoEncontrado("sumiu", status=404)
    log = sincronizar(conexao, fake)
    conexao.refresh_from_db()
    assert log.resultado == "erro"
    assert (conexao.ativa, conexao.status) == (False, "NAO_ENCONTRADO")


def test_nao_roda_duas_ao_mesmo_tempo(conexao, fake):
    ConexaoPluggy.objects.filter(pk=conexao.pk).update(sincronizando_desde=timezone.now())
    with pytest.raises(SincronizacaoEmAndamento):
        sincronizar(conexao, fake)


def test_conta_da_pluggy_de_outro_usuario_nao_e_tocada(conexao, fake, outro_usuario, hoje):
    alheia = ContaFinanceiraFactory(usuario=outro_usuario, pluggy_account_id=CARTAO, nome="Dele")
    log = sincronizar(conexao, fake)
    assert log.resultado == "parcial"
    alheia.refresh_from_db()
    assert (alheia.nome, alheia.usuario) == ("Dele", outro_usuario)
    assert not Transacao.objects.filter(usuario=outro_usuario).exists()


# --- Transações que sumiram --------------------------------------------------------------


def _sem(fake, conta, *ids):
    """Tira as transações da resposta e põe a última sincronização em 01/11, para que a
    janela (última - 7 dias) cubra as datas de novembro das fixtures."""
    fake.transacoes[conta] = [t for t in fake.transacoes[conta] if t["id"] not in ids]
    ConexaoPluggy.objects.update(
        ultima_sincronizacao=datetime.datetime(2026, 11, 1, 12, tzinfo=datetime.UTC)
    )


def test_fora_da_janela_nao_e_marcada(conexao, fake, hoje):
    sincronizar(conexao, fake)
    fake.transacoes[CORRENTE] = [t for t in fake.transacoes[CORRENTE] if t["id"] != "tx-c-001"]
    ConexaoPluggy.objects.update(
        ultima_sincronizacao=datetime.datetime(2026, 11, 19, 12, tzinfo=datetime.UTC)
    )
    log = sincronizar(conexao, fake)  # janela começa em 12/11; a de 10/11 está fora
    assert log.resultado == "sucesso"
    assert tx("tx-c-001").removida_na_origem_em is None


def test_sumida_da_janela_e_marcada_e_ignorada_mas_nao_apagada(conexao, fake, hoje):
    sincronizar(conexao, fake)
    for i in range(6):  # janela maior, para a trava de 20% não disparar
        fake.transacoes[CORRENTE].append(
            {**transacoes(CORRENTE)[0], "id": f"tx-extra-{i}", "description": f"Compra {i}"}
        )
    sincronizar(conexao, fake)
    _sem(fake, CORRENTE, "tx-c-001")
    log = sincronizar(conexao, fake)
    sumida = tx("tx-c-001")
    assert sumida.removida_na_origem_em is not None
    assert sumida.ignorada
    assert log.transacoes_removidas == 1
    assert log.resultado == "sucesso"


def test_sumida_com_intervencao_nao_e_ignorada(conexao, fake, hoje):
    for i in range(6):
        fake.transacoes[CORRENTE].append(
            {**transacoes(CORRENTE)[0], "id": f"tx-extra-{i}", "description": f"Compra {i}"}
        )
    sincronizar(conexao, fake)
    atualizar_transacao(tx("tx-c-001"), observacao="guardar")
    _sem(fake, CORRENTE, "tx-c-001")
    sincronizar(conexao, fake)
    sumida = tx("tx-c-001")
    assert sumida.removida_na_origem_em is not None
    assert not sumida.ignorada


def test_sumida_que_volta_perde_a_marca(conexao, fake, hoje):
    for i in range(6):
        fake.transacoes[CORRENTE].append(
            {**transacoes(CORRENTE)[0], "id": f"tx-extra-{i}", "description": f"Compra {i}"}
        )
    sincronizar(conexao, fake)
    guardadas = list(fake.transacoes[CORRENTE])
    _sem(fake, CORRENTE, "tx-c-001")
    sincronizar(conexao, fake)
    fake.transacoes[CORRENTE] = guardadas
    sincronizar(conexao, fake)
    voltou = tx("tx-c-001")
    assert voltou.removida_na_origem_em is None
    assert not voltou.ignorada


def test_trava_de_20_por_cento(conexao, fake, hoje):
    sincronizar(conexao, fake)
    _sem(fake, CORRENTE, "tx-c-001", "tx-c-002")  # 2 de 5 = 40%
    log = sincronizar(conexao, fake)
    assert log.resultado == SincronizacaoLog.Resultado.PARCIAL
    assert "trava de segurança" in log.mensagem
    assert not Transacao.objects.exclude(removida_na_origem_em=None).exists()


def test_erro_de_paginacao_nao_marca_sumidas(conexao, fake, hoje):
    sincronizar(conexao, fake)

    def quebra_no_meio(account_id, data_inicio, data_fim=None):
        yield transacoes(CORRENTE)[0]
        raise ErroPluggy("cursor inválido", status=500)

    fake.iterar_transacoes = quebra_no_meio
    log = sincronizar(conexao, fake)
    assert log.resultado == "parcial"
    assert not Transacao.objects.exclude(removida_na_origem_em=None).exists()


def test_evento_deleted_apaga_so_sem_intervencao(conexao, fake, hoje):
    sincronizar(conexao, fake)
    atualizar_transacao(tx("tx-c-002"), observacao="importante")
    resultado = remover_transacoes(conexao, ["tx-c-001", "tx-c-002", "inexistente"])
    assert resultado == {"apagadas": 1, "marcadas": 1}
    assert not Transacao.objects.filter(pluggy_transaction_id="tx-c-001").exists()
    assert tx("tx-c-002").removida_na_origem_em is not None
    # Idempotente.
    assert remover_transacoes(conexao, ["tx-c-001", "tx-c-002"]) == {"apagadas": 0, "marcadas": 0}


def test_evento_deleted_nao_mexe_em_outro_usuario(conexao, fake, outro_usuario, hoje):
    sincronizar(conexao, fake)
    conexao_alheia = ConexaoPluggyFactory(usuario=outro_usuario)
    conta_alheia = ContaFinanceiraFactory(usuario=outro_usuario, conexao_pluggy=conexao_alheia)
    alheia = TransacaoFactory(
        usuario=outro_usuario, conta=conta_alheia, pluggy_transaction_id="tx-alheia"
    )
    # Ids de outro usuário num evento do meu item: nada acontece com eles.
    assert remover_transacoes(conexao, ["tx-alheia"]) == {"apagadas": 0, "marcadas": 0}
    assert Transacao.objects.filter(pk=alheia.pk).exists()
    # E um evento do item alheio não apaga as minhas.
    assert remover_transacoes(conexao_alheia, ["tx-c-001"]) == {"apagadas": 0, "marcadas": 0}
    assert Transacao.objects.filter(pluggy_transaction_id="tx-c-001").exists()


# --- Ocorrências --------------------------------------------------------------------------


def test_casa_ocorrencias_dos_meses_afetados(conexao, fake, usuario, hoje):
    recorrencia = RecorrenciaFactory(
        usuario=usuario, tipo="receita", valor_previsto_centavos=250_000, dia_do_mes=5
    )
    recorrencia.categoria.tipo = "receita"
    recorrencia.categoria.save()
    ocorrencia = OcorrenciaFactory(recorrencia=recorrencia, mes_referencia=d(2026, 11, 1))
    sincronizar(conexao, fake)
    ocorrencia.refresh_from_db()
    assert ocorrencia.status == Ocorrencia.Status.PAGA
    assert ocorrencia.transacao == tx("tx-c-002")
