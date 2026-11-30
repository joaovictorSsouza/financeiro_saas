"""Tela de Ajustes (PR C1): categorias, regras, orçamentos, aviso do lançamento e CSV."""

import datetime

import pytest

from apps.financas.models import Categoria, Orcamento, RegraCategoria, Transacao

from .factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    OrcamentoFactory,
    RecorrenciaFactory,
    RegraCategoriaFactory,
    TransacaoFactory,
)
from .isolamento import verificar_isolamento

pytestmark = pytest.mark.django_db
d = datetime.date

CATEGORIAS = "/api/v1/categorias/"
REGRAS = "/api/v1/regras/"
ORCAMENTOS = "/api/v1/orcamentos/"
TRANSACOES = "/api/v1/transacoes/"
EXPORTAR = "/api/v1/transacoes/exportar/"
PROGRESSO = "/api/v1/dashboard/orcamentos/"


# --- Categorias -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("transacoes", "recorrencias", "subcategorias", "mensagem"),
    [
        (2, 0, 0, "Esta categoria tem 2 transações. Desative-a em vez de apagar."),
        (0, 1, 0, "Esta categoria tem 1 conta fixa. Desative-a em vez de apagar."),
        (0, 0, 1, "Esta categoria tem 1 subcategoria. Desative-a em vez de apagar."),
        (
            1,
            2,
            1,
            "Esta categoria tem 1 transação, 2 contas fixas e 1 subcategoria. "
            "Desative-a em vez de apagar.",
        ),
    ],
)
def test_categoria_em_uso_nao_e_apagada(
    cliente_autenticado, usuario, transacoes, recorrencias, subcategorias, mensagem
):
    categoria = CategoriaFactory(usuario=usuario)
    TransacaoFactory.create_batch(transacoes, usuario=usuario, categoria=categoria)
    RecorrenciaFactory.create_batch(recorrencias, usuario=usuario, categoria=categoria)
    CategoriaFactory.create_batch(subcategorias, usuario=usuario, categoria_pai=categoria)
    resposta = cliente_autenticado.delete(f"{CATEGORIAS}{categoria.pk}/")
    assert resposta.status_code == 409
    assert resposta.json()["detail"] == mensagem
    assert Categoria.objects.filter(pk=categoria.pk).exists()


def test_categoria_sem_uso_e_apagada_com_regras_e_orcamentos(cliente_autenticado, usuario):
    categoria = CategoriaFactory(usuario=usuario)
    RegraCategoriaFactory(usuario=usuario, categoria=categoria)
    OrcamentoFactory(usuario=usuario, categoria=categoria)
    assert cliente_autenticado.delete(f"{CATEGORIAS}{categoria.pk}/").status_code == 204
    assert not RegraCategoria.objects.exists()
    assert not Orcamento.objects.exists()


def test_edita_nome_icone_e_cor(cliente_autenticado, usuario):
    categoria = CategoriaFactory(usuario=usuario, nome="Pets")
    resposta = cliente_autenticado.patch(
        f"{CATEGORIAS}{categoria.pk}/", {"nome": "Bichos", "icone": "pawprint", "cor": "#B79BFF"}
    )
    assert resposta.status_code == 200, resposta.json()
    assert (resposta.json()["nome"], resposta.json()["icone"], resposta.json()["cor"]) == (
        "Bichos",
        "pawprint",
        "#B79BFF",
    )


def test_desativar_a_pai_desativa_as_subcategorias_e_reativar_reativa(cliente_autenticado, usuario):
    pai = CategoriaFactory(usuario=usuario)
    filha = CategoriaFactory(usuario=usuario, categoria_pai=pai)
    outra = CategoriaFactory(usuario=usuario)
    assert cliente_autenticado.patch(f"{CATEGORIAS}{pai.pk}/", {"ativa": False}).status_code == 200
    filha.refresh_from_db()
    outra.refresh_from_db()
    assert (filha.ativa, outra.ativa) == (False, True)
    # Subcategoria não pode ser reativada com a pai desativada.
    resposta = cliente_autenticado.patch(f"{CATEGORIAS}{filha.pk}/", {"ativa": True})
    assert resposta.status_code == 400
    assert "ativa" in resposta.json()
    cliente_autenticado.patch(f"{CATEGORIAS}{pai.pk}/", {"ativa": True})
    filha.refresh_from_db()
    assert filha.ativa


def test_desativar_categoria_de_outro_usuario_e_404(cliente_autenticado, outro_usuario):
    alheia = CategoriaFactory(usuario=outro_usuario)
    filha = CategoriaFactory(usuario=outro_usuario, categoria_pai=alheia)
    assert cliente_autenticado.patch(f"{CATEGORIAS}{alheia.pk}/", {"ativa": False}).status_code == (
        404
    )
    filha.refresh_from_db()
    assert filha.ativa


# --- Regras ---------------------------------------------------------------------


def test_previa_conta_as_transacoes_que_a_regra_pegaria(cliente_autenticado, usuario):
    mercado = CategoriaFactory(usuario=usuario, nome="Mercado")
    salario = CategoriaFactory(usuario=usuario, nome="Salário", tipo="receita")
    TransacaoFactory(usuario=usuario, descricao="Pão de Açúcar 123", data=d(2026, 11, 3))
    TransacaoFactory(usuario=usuario, descricao="PAO DE ACUCAR", data=d(2026, 11, 5))
    TransacaoFactory(usuario=usuario, descricao="Pão de açúcar", categoria=mercado)  # já está
    TransacaoFactory(  # categoria manual: as regras nunca mexem
        usuario=usuario,
        descricao="Pão de Açúcar",
        categoria=salario,
        categoria_definida_manualmente=True,
        tipo="entrada",
    )
    TransacaoFactory(usuario=usuario, descricao="Padaria")
    outro = CategoriaFactory().usuario
    TransacaoFactory(usuario=outro, descricao="Pão de Açúcar")

    resposta = cliente_autenticado.post(
        f"{REGRAS}previa/", {"valor": "pao de acucar", "categoria": str(mercado.pk)}
    )
    assert resposta.status_code == 200, resposta.json()
    corpo = resposta.json()
    assert (corpo["total"], corpo["mudariam"]) == (3, 2)
    assert sorted(e["descricao"] for e in corpo["exemplos"]) == [
        "PAO DE ACUCAR",
        "Pão de Açúcar 123",
        "Pão de açúcar",
    ]
    assert not RegraCategoria.objects.exists()  # nada é gravado
    assert outro.transacoes.get().categoria is None


def test_previa_sem_categoria_e_operadores(cliente_autenticado, usuario):
    TransacaoFactory(usuario=usuario, descricao="Uber trip")
    TransacaoFactory(usuario=usuario, descricao="Pagamento Uber")
    previa = cliente_autenticado.post(
        f"{REGRAS}previa/", {"valor": "uber", "operador": "comeca_com"}
    )
    assert previa.json()["total"] == 1
    assert previa.json()["mudariam"] is None


def test_previa_nao_aceita_categoria_de_outro_usuario(cliente_autenticado, outro_usuario):
    alheia = CategoriaFactory(usuario=outro_usuario)
    resposta = cliente_autenticado.post(
        f"{REGRAS}previa/", {"valor": "x", "categoria": str(alheia.pk)}
    )
    assert resposta.status_code == 400
    assert "categoria" in resposta.json()


def test_previa_exige_texto(cliente_autenticado):
    assert cliente_autenticado.post(f"{REGRAS}previa/", {"valor": "  "}).status_code == 400


def test_reordenar_define_as_prioridades(cliente_autenticado, usuario):
    a, b, c = RegraCategoriaFactory.create_batch(3, usuario=usuario)
    resposta = cliente_autenticado.post(
        f"{REGRAS}reordenar/", {"ids": [str(c.pk), str(a.pk), str(b.pk)]}, format="json"
    )
    assert resposta.status_code == 204
    ordem = RegraCategoria.objects.order_by("-prioridade").values_list("pk", flat=True)
    assert list(ordem) == [c.pk, a.pk, b.pk]


def test_reordenar_exige_todas_as_regras_do_usuario(cliente_autenticado, usuario, outro_usuario):
    a, b = RegraCategoriaFactory.create_batch(2, usuario=usuario)
    alheia = RegraCategoriaFactory(usuario=outro_usuario, prioridade=7)
    for ids in ([a.pk], [a.pk, b.pk, alheia.pk], [a.pk, a.pk, b.pk]):
        resposta = cliente_autenticado.post(
            f"{REGRAS}reordenar/", {"ids": [str(i) for i in ids]}, format="json"
        )
        assert resposta.status_code == 400, ids
    alheia.refresh_from_db()
    assert alheia.prioridade == 7


def test_aplicar_respeita_categoria_manual_e_grava_em_lote(
    cliente_autenticado, usuario, django_assert_max_num_queries
):
    mercado = CategoriaFactory(usuario=usuario)
    lazer = CategoriaFactory(usuario=usuario)
    RegraCategoriaFactory(usuario=usuario, valor="mercado", categoria=mercado)
    automaticas = TransacaoFactory.create_batch(20, usuario=usuario, descricao="Mercado X")
    manual = TransacaoFactory(
        usuario=usuario, descricao="Mercado", categoria=lazer, categoria_definida_manualmente=True
    )
    with django_assert_max_num_queries(8):  # independe do número de transações
        resposta = cliente_autenticado.post(f"{REGRAS}aplicar/")
    assert resposta.json() == {"alteradas": 20}
    assert {
        t.categoria_id for t in Transacao.objects.filter(pk__in=[a.pk for a in automaticas])
    } == {mercado.pk}
    manual.refresh_from_db()
    assert manual.categoria == lazer
    assert cliente_autenticado.post(f"{REGRAS}aplicar/").json() == {"alteradas": 0}


# --- Orçamentos -----------------------------------------------------------------


def test_repetir_copia_para_os_11_meses_seguintes_sem_sobrescrever(cliente_autenticado, usuario):
    categoria = CategoriaFactory(usuario=usuario)
    OrcamentoFactory(
        usuario=usuario, categoria=categoria, mes_referencia=d(2027, 2, 1), limite_centavos=999
    )
    resposta = cliente_autenticado.post(
        ORCAMENTOS,
        {
            "categoria": str(categoria.pk),
            "mes_referencia": "2026-11-15",
            "limite_centavos": 50_000,
            "repetir": True,
        },
    )
    assert resposta.status_code == 201, resposta.json()
    assert resposta.json()["meses_repetidos"] == 10
    meses = dict(
        Orcamento.objects.filter(categoria=categoria).values_list(
            "mes_referencia", "limite_centavos"
        )
    )
    assert len(meses) == 12
    assert meses[d(2026, 11, 1)] == meses[d(2027, 10, 1)] == 50_000
    assert meses[d(2027, 2, 1)] == 999  # já existia: não muda
    assert d(2027, 11, 1) not in meses


def test_repetir_na_edicao(cliente_autenticado, usuario):
    orcamento = OrcamentoFactory(usuario=usuario, mes_referencia=d(2026, 11, 1))
    resposta = cliente_autenticado.patch(
        f"{ORCAMENTOS}{orcamento.pk}/", {"limite_centavos": 70_000, "repetir": True}
    )
    assert resposta.json()["meses_repetidos"] == 11
    assert set(Orcamento.objects.values_list("limite_centavos", flat=True)) == {70_000}


def test_sem_repetir_cria_so_o_mes(cliente_autenticado, usuario):
    categoria = CategoriaFactory(usuario=usuario)
    resposta = cliente_autenticado.post(
        ORCAMENTOS,
        {"categoria": str(categoria.pk), "mes_referencia": "2026-11-01", "limite_centavos": 1},
    )
    assert resposta.json()["meses_repetidos"] == 0
    assert Orcamento.objects.count() == 1


def test_repetir_nao_cria_para_outro_usuario(cliente_autenticado, usuario, outro_usuario):
    alheia = CategoriaFactory(usuario=outro_usuario)
    resposta = cliente_autenticado.post(
        ORCAMENTOS,
        {
            "categoria": str(alheia.pk),
            "mes_referencia": "2026-11-01",
            "limite_centavos": 1,
            "repetir": True,
        },
    )
    assert resposta.status_code == 400
    assert not Orcamento.objects.exists()


def test_isolamento_orcamentos(cliente_autenticado, usuario, outro_usuario):
    verificar_isolamento(
        cliente_autenticado,
        ORCAMENTOS,
        OrcamentoFactory(usuario=outro_usuario),
        {
            "categoria": str(CategoriaFactory(usuario=usuario).pk),
            "mes_referencia": "2026-11-01",
            "limite_centavos": 1,
            "repetir": True,
        },
    )
    assert Orcamento.objects.filter(usuario=usuario).count() == 0


def test_progresso_dos_orcamentos_com_realizado_e_previsto(cliente_autenticado, usuario, hoje):
    conta = ContaFinanceiraFactory(usuario=usuario)
    alimentacao = CategoriaFactory(usuario=usuario, nome="Alimentação")
    mercado = CategoriaFactory(usuario=usuario, nome="Mercado", categoria_pai=alimentacao)
    lazer = CategoriaFactory(usuario=usuario, nome="Lazer")
    OrcamentoFactory(usuario=usuario, categoria=alimentacao, limite_centavos=10_000)
    OrcamentoFactory(usuario=usuario, categoria=lazer, limite_centavos=10_000)
    TransacaoFactory(
        usuario=usuario, conta=conta, categoria=mercado, valor_centavos=8_500, data=hoje
    )
    TransacaoFactory(  # agendada
        usuario=usuario, conta=conta, categoria=lazer, valor_centavos=3_000, data=d(2026, 11, 25)
    )
    luz = RecorrenciaFactory(usuario=usuario, categoria=mercado, valor_previsto_centavos=2_000)
    OcorrenciaFactory(recorrencia=luz, mes_referencia=d(2026, 11, 1), vencimento=d(2026, 11, 28))
    so_marcada = RecorrenciaFactory(usuario=usuario, categoria=lazer, valor_previsto_centavos=500)
    OcorrenciaFactory(recorrencia=so_marcada, mes_referencia=d(2026, 11, 1), status="paga")

    corpo = cliente_autenticado.get(PROGRESSO, {"mes": "2026-11"}).json()
    resumido = [
        (
            o["nome"],
            o["gasto_centavos"],
            o["previsto_centavos"],
            o["percentual"],
            o["faixa"],
            o["pode_estourar"],
        )
        for o in corpo
    ]
    assert resumido == [
        ("Alimentação", 8_500, 2_000, 85.0, "alerta", True),
        ("Lazer", 500, 3_000, 5.0, "normal", False),
    ]

    # Mês passado: só realizado.
    passado = cliente_autenticado.get(PROGRESSO, {"mes": "2026-10"}).json()
    assert passado == []
    OrcamentoFactory(usuario=usuario, categoria=lazer, mes_referencia=d(2026, 10, 1))
    # O GET de outubro já gerou as contas fixas do mês, não pagas: não viram previsto.
    passado = cliente_autenticado.get(PROGRESSO, {"mes": "2026-10"}).json()
    assert [(o["gasto_centavos"], o["previsto_centavos"]) for o in passado] == [(0, 0)]


def test_progresso_nao_mistura_usuarios(cliente_autenticado, outro_usuario, hoje):
    categoria = CategoriaFactory(usuario=outro_usuario)
    OrcamentoFactory(usuario=outro_usuario, categoria=categoria)
    TransacaoFactory(usuario=outro_usuario, categoria=categoria, data=hoje)
    assert cliente_autenticado.get(PROGRESSO, {"mes": "2026-11"}).json() == []


def test_progresso_mes_invalido(cliente_autenticado):
    assert cliente_autenticado.get(PROGRESSO, {"mes": "2026-13"}).status_code == 400


# --- Aviso de orçamento no lançamento -------------------------------------------


@pytest.fixture
def orcado(usuario):
    c = type("Orcado", (), {})()
    c.conta = ContaFinanceiraFactory(usuario=usuario)
    c.alimentacao = CategoriaFactory(usuario=usuario, nome="Alimentação")
    c.mercado = CategoriaFactory(usuario=usuario, nome="Mercado", categoria_pai=c.alimentacao)
    OrcamentoFactory(usuario=usuario, categoria=c.alimentacao, limite_centavos=10_000)
    return c


def _lancar(cliente, c, valor, categoria=None, data="2026-11-20", tipo="saida"):
    resposta = cliente.post(
        TRANSACOES,
        {
            "conta": str(c.conta.pk),
            "data": data,
            "descricao": "Compra",
            "valor_centavos": valor,
            "tipo": tipo,
            "categoria": str((categoria or c.mercado).pk),
        },
    )
    assert resposta.status_code == 201, resposta.json()
    return resposta.json()["alerta_orcamento"]


def test_alerta_ao_passar_de_80_e_de_100(cliente_autenticado, orcado, hoje):
    assert _lancar(cliente_autenticado, orcado, 7_000) is None  # 70%
    alerta = _lancar(cliente_autenticado, orcado, 1_000)  # 80%
    assert alerta == {
        "categoria": str(orcado.alimentacao.pk),
        "nome": "Alimentação",
        "percentual": 80.0,
        "faixa": "alerta",
    }
    assert _lancar(cliente_autenticado, orcado, 1_000) is None  # 90%: continua em alerta
    assert _lancar(cliente_autenticado, orcado, 1_500)["faixa"] == "estourado"  # 105%
    assert _lancar(cliente_autenticado, orcado, 1_000) is None  # já estourado


def test_alerta_direto_para_estourado(cliente_autenticado, orcado, hoje):
    alerta = _lancar(cliente_autenticado, orcado, 12_000, categoria=orcado.alimentacao)
    assert (alerta["faixa"], alerta["percentual"]) == ("estourado", 120.0)


def test_sem_alerta_para_agendada_entrada_ou_sem_orcamento(
    cliente_autenticado, usuario, orcado, hoje
):
    assert _lancar(cliente_autenticado, orcado, 9_000, data="2026-11-28") is None  # agendada
    assert _lancar(cliente_autenticado, orcado, 9_000, tipo="entrada") is None  # estorno
    sem_orcamento = CategoriaFactory(usuario=usuario)
    assert _lancar(cliente_autenticado, orcado, 99_000, categoria=sem_orcamento) is None


def test_alerta_so_na_criacao(cliente_autenticado, orcado, hoje):
    criada = cliente_autenticado.post(
        TRANSACOES,
        {
            "conta": str(orcado.conta.pk),
            "data": "2026-11-20",
            "descricao": "X",
            "valor_centavos": 100,
            "tipo": "saida",
        },
    ).json()
    editada = cliente_autenticado.patch(
        f"{TRANSACOES}{criada['id']}/", {"valor_centavos": 50_000}
    ).json()
    assert editada["alerta_orcamento"] is None
    assert cliente_autenticado.get(f"{TRANSACOES}{criada['id']}/").json()["alerta_orcamento"] is (
        None
    )


def test_alerta_ignora_gastos_de_outro_usuario(cliente_autenticado, orcado, outro_usuario, hoje):
    TransacaoFactory(usuario=outro_usuario, categoria=CategoriaFactory(usuario=outro_usuario))
    assert _lancar(cliente_autenticado, orcado, 7_000) is None


# --- Exportar CSV ---------------------------------------------------------------


def _linhas(resposta) -> list[str]:
    assert resposta.content.startswith(b"\xef\xbb\xbf")  # BOM: o Excel lê os acentos
    return resposta.content.decode("utf-8-sig").split("\r\n")[:-1]


def test_exportar_mes(cliente_autenticado, usuario):
    conta = ContaFinanceiraFactory(usuario=usuario, nome="Nubank")
    pai = CategoriaFactory(usuario=usuario, nome="Alimentação")
    mercado = CategoriaFactory(usuario=usuario, nome="Mercado", categoria_pai=pai)
    TransacaoFactory(
        usuario=usuario,
        conta=conta,
        data=d(2026, 11, 5),
        descricao="Pão; leite",
        categoria=mercado,
        valor_centavos=123_456,
    )
    TransacaoFactory(
        usuario=usuario,
        conta=conta,
        data=d(2026, 11, 2),
        descricao="Salário",
        tipo="entrada",
        valor_centavos=500_000,
    )
    TransacaoFactory(usuario=usuario, conta=conta, data=d(2026, 12, 1), descricao="Fora")

    resposta = cliente_autenticado.get(EXPORTAR, {"mes": "2026-11"})
    assert resposta.status_code == 200
    assert resposta["Content-Type"] == "text/csv; charset=utf-8"
    assert resposta["Content-Disposition"] == 'attachment; filename="transacoes_2026-11.csv"'
    assert _linhas(resposta) == [
        "Data;Descrição;Categoria;Conta;Tipo;Valor",
        "02/11/2026;Salário;;Nubank;Entrada;5000,00",
        '05/11/2026;"Pão; leite";Alimentação > Mercado;Nubank;Saída;-1234,56',
    ]


def test_exportar_intervalo_com_divisao_e_protecao_contra_formula(cliente_autenticado, usuario):
    conta = ContaFinanceiraFactory(usuario=usuario, nome="=HYPERLINK()")
    original = TransacaoFactory(
        usuario=usuario, conta=conta, data=d(2026, 1, 10), valor_centavos=1_000, dividida=True
    )
    TransacaoFactory(
        usuario=usuario,
        conta=conta,
        data=d(2026, 1, 10),
        valor_centavos=5,
        descricao="+parte",
        transacao_pai=original,
    )
    TransacaoFactory(usuario=usuario, conta=conta, data=d(2026, 4, 1), descricao="@fora")

    resposta = cliente_autenticado.get(EXPORTAR, {"inicio": "2026-01-01", "fim": "2026-03-31"})
    assert resposta["Content-Disposition"] == (
        'attachment; filename="transacoes_2026-01-01_a_2026-03-31.csv"'
    )
    assert _linhas(resposta)[1:] == ["10/01/2026;'+parte;;'=HYPERLINK();Saída;-0,05"]


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"mes": "2026-13"},
        {"inicio": "2026-01-01"},
        {"inicio": "2026-02-01", "fim": "2026-01-01"},
        {"inicio": "01/01/2026", "fim": "2026-01-31"},
        {"inicio": "2020-01-01", "fim": "2026-01-31"},
    ],
)
def test_exportar_periodo_invalido(cliente_autenticado, params):
    assert cliente_autenticado.get(EXPORTAR, params).status_code == 400


def test_exportar_so_do_usuario(cliente_autenticado, usuario, outro_usuario):
    TransacaoFactory(usuario=outro_usuario, data=d(2026, 11, 5), descricao="Alheia")
    TransacaoFactory(usuario=usuario, data=d(2026, 11, 5), descricao="Minha")
    linhas = _linhas(cliente_autenticado.get(EXPORTAR, {"mes": "2026-11"}))
    assert len(linhas) == 2
    assert "Minha" in linhas[1]


def test_exportar_exige_autenticacao(api_client):
    assert api_client.get(EXPORTAR, {"mes": "2026-11"}).status_code == 401
