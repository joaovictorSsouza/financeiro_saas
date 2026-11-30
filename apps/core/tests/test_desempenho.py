"""Limites de queries dos endpoints principais e "GET não escreve".

Com o banco longe (Supabase), cada query custa uma ida e volta inteira: estes testes
impedem que o número volte a crescer sem ninguém perceber. Os limites não dependem da
quantidade de dados (sem N+1). A autenticação JWT de verdade soma 1 query (o usuário);
aqui o cliente usa `force_authenticate`.
"""

import datetime

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.financas.models import Categoria
from apps.financas.services.ocorrencias import sincronizar_recorrencia
from apps.financas.services.transacoes import criar_transacao, dividir_transacao
from apps.financas.services.transferencias import criar_transferencia
from apps.financas.tests.factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OrcamentoFactory,
    RecorrenciaFactory,
)

pytestmark = pytest.mark.django_db

ESCRITAS = ("INSERT", "UPDATE", "DELETE")


def _cenario(usuario, hoje, n):
    corrente = ContaFinanceiraFactory(usuario=usuario)
    poupanca = ContaFinanceiraFactory(usuario=usuario, tipo="poupanca")
    cartao = ContaFinanceiraFactory(
        usuario=usuario, tipo="cartao_credito", dia_fechamento=5, dia_vencimento=15
    )
    pai = CategoriaFactory(usuario=usuario, nome="Casa")
    filhas = [CategoriaFactory(usuario=usuario, categoria_pai=pai) for _ in range(3)]
    receita = CategoriaFactory(usuario=usuario, tipo=Categoria.Tipo.RECEITA)
    for i in range(n):
        criar_transacao(
            usuario,
            conta=cartao if i % 3 else corrente,
            data=hoje - datetime.timedelta(days=i % 40),
            descricao=f"Compra {i}",
            valor_centavos=1_000 + i,
            tipo="saida",
            categoria=filhas[i % 3],
        )
    criar_transacao(
        usuario,
        conta=corrente,
        data=hoje,
        descricao="Salário",
        valor_centavos=500_000,
        tipo="entrada",
        categoria=receita,
    )
    grande = criar_transacao(
        usuario,
        conta=corrente,
        data=hoje,
        descricao="Mercado",
        valor_centavos=9_000,
        tipo="saida",
        categoria=filhas[0],
    )
    dividir_transacao(
        grande,
        [
            {"valor_centavos": 4_000, "categoria": filhas[0]},
            {"valor_centavos": 5_000, "categoria": filhas[1]},
        ],
    )
    for i in range(n // 5 + 1):
        sincronizar_recorrencia(
            RecorrenciaFactory(usuario=usuario, categoria=filhas[i % 3], dia_do_mes=1 + i % 28),
            hoje=hoje,
        )
    for categoria in [pai, *filhas[:2]]:
        OrcamentoFactory(usuario=usuario, categoria=categoria, mes_referencia=hoje.replace(day=1))
    # Planejamento: agendadas nos próximos meses e transferências (pagar fatura, poupança).
    for i in range(n // 4 + 1):
        criar_transacao(
            usuario,
            conta=cartao if i % 2 else corrente,
            data=hoje + datetime.timedelta(days=3 + i * 7),
            descricao=f"Agendada {i}",
            valor_centavos=2_000 + i,
            tipo="saida",
            categoria=filhas[i % 3],
        )
    criar_transferencia(
        usuario,
        origem=corrente,
        destino=cartao,
        valor_centavos=10_000,
        data=hoje + datetime.timedelta(days=20),
    )
    criar_transferencia(usuario, origem=corrente, destino=poupanca, valor_centavos=5_000, data=hoje)
    return cartao


# (endpoint, máximo de queries). O resumo era 26 (+3 escritas) antes do marcador de mês e
# continua em 11 com a projeção do mês e dos 3 seguintes (o planejamento carrega tudo em 3
# queries: contas, linha do tempo das transações e ocorrências previstas).
LIMITES = [
    ("/api/v1/dashboard/resumo/", 11),
    ("/api/v1/dashboard/resumo/?mes=2027-01", 11),
    ("/api/v1/dashboard/resumo/?mes=2026-09", 11),
    ("/api/v1/dashboard/fim-do-mes/", 5),
    ("/api/v1/dashboard/evolucao/", 1),
    ("/api/v1/transacoes/?page_size=100", 3),
    ("/api/v1/ocorrencias/?page_size=200", 3),
    ("/api/v1/contas/?page_size=200", 2),
    ("/api/v1/categorias/?page_size=200", 2),
    ("/api/v1/recorrencias/?page_size=200", 2),
    ("/api/v1/me/", 0),
    # Tela de orçamentos: marcador do mês, gastos (2), categorias e orçamentos.
    ("/api/v1/dashboard/orcamentos/", 5),
    ("/api/v1/dashboard/orcamentos/?mes=2026-09", 5),
    ("/api/v1/orcamentos/?mes=2026-11&page_size=200", 2),
    ("/api/v1/regras/?page_size=200", 2),
    ("/api/v1/transacoes/exportar/?mes=2026-11", 1),
]


@pytest.mark.parametrize("n", [5, 40])
@pytest.mark.parametrize(("url", "maximo"), LIMITES)
def test_limite_de_queries_independe_do_volume(
    cliente_autenticado, usuario, hoje, django_assert_max_num_queries, url, maximo, n
):
    _cenario(usuario, hoje, n)
    cliente_autenticado.get(url)  # primeira leitura do mês: pode preparar
    with django_assert_max_num_queries(maximo):
        assert cliente_autenticado.get(url).status_code == 200


@pytest.mark.parametrize(("url", "_maximo"), LIMITES)
def test_get_nao_escreve_no_banco(cliente_autenticado, usuario, hoje, url, _maximo):
    _cenario(usuario, hoje, 10)
    cliente_autenticado.get(url)
    with CaptureQueriesContext(connection) as ctx:
        cliente_autenticado.get(url)
    escritas = [q["sql"] for q in ctx.captured_queries if q["sql"].lstrip().startswith(ESCRITAS)]
    assert escritas == []


def test_mes_futuro_ja_preparado_pela_rotina_nao_escreve(cliente_autenticado, usuario, hoje):
    from apps.financas.tarefas import tarefa_preparo_diario

    _cenario(usuario, hoje, 5)
    tarefa_preparo_diario()
    with CaptureQueriesContext(connection) as ctx:
        # A rotina prepara o mês atual e os 3 seguintes: o resumo do mês atual (com a faixa
        # dos 3 meses) e as ocorrências de dezembro não escrevem.
        cliente_autenticado.get("/api/v1/dashboard/resumo/", {"mes": "2026-11"})
        cliente_autenticado.get("/api/v1/ocorrencias/", {"mes": "2026-12"})
    assert not [q for q in ctx.captured_queries if q["sql"].lstrip().startswith(ESCRITAS)]


def test_fatura_do_cartao_com_poucas_queries(
    cliente_autenticado, usuario, hoje, django_assert_max_num_queries
):
    cartao = _cenario(usuario, hoje, 40)
    with django_assert_max_num_queries(4):  # a conta + o planejamento (3)
        assert cliente_autenticado.get(f"/api/v1/contas/{cartao.pk}/fatura/").status_code == 200


def test_volume_de_producao_primeira_leitura_e_as_seguintes(
    cliente_autenticado, usuario, hoje, django_assert_max_num_queries
):
    """O cenário do diagnóstico em produção logo depois da migração do banco: ~320
    transações, 14 categorias e nenhum mês preparado. A 1ª leitura prepara os meses (gera
    as ocorrências e casa: escreve); as seguintes ficam no limite de sempre."""
    from apps.accounts.signals import usuario_registrado
    from apps.financas.models import MesPreparado
    from apps.financas.tests.factories import TransacaoFactory

    usuario_registrado.send(sender=type(usuario), usuario=usuario)
    assert Categoria.objects.filter(usuario=usuario).count() == 14
    _cenario(usuario, hoje, 5)
    conta = usuario.contas_financeiras.first()
    categorias = list(Categoria.objects.filter(usuario=usuario, tipo="gasto"))
    TransacaoFactory.create_batch(
        320,
        usuario=usuario,
        conta=conta,
        data=factory_data(hoje),
        categoria=factory_categoria(categorias),
    )
    MesPreparado.objects.filter(usuario=usuario).delete()

    with CaptureQueriesContext(connection) as primeira:
        cliente_autenticado.get("/api/v1/dashboard/resumo/")
    assert len(primeira.captured_queries) > 11  # preparou os meses
    with django_assert_max_num_queries(11):
        cliente_autenticado.get("/api/v1/dashboard/resumo/")


def factory_data(hoje):
    import factory

    return factory.Sequence(lambda i: hoje - datetime.timedelta(days=i % 60))


def factory_categoria(categorias):
    import factory

    return factory.Iterator(categorias)
