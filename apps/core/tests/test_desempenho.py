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
    cartao = ContaFinanceiraFactory(usuario=usuario, tipo="cartao_credito")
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


# (endpoint, máximo de queries). O resumo era 26 (+3 escritas) antes do marcador de mês.
LIMITES = [
    ("/api/v1/dashboard/resumo/", 11),
    ("/api/v1/dashboard/evolucao/", 1),
    ("/api/v1/transacoes/?page_size=100", 3),
    ("/api/v1/ocorrencias/?page_size=200", 3),
    ("/api/v1/contas/?page_size=200", 2),
    ("/api/v1/categorias/?page_size=200", 2),
    ("/api/v1/recorrencias/?page_size=200", 2),
    ("/api/v1/me/", 0),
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
        cliente_autenticado.get("/api/v1/dashboard/resumo/", {"mes": "2026-12"})
        cliente_autenticado.get("/api/v1/ocorrencias/", {"mes": "2026-12"})
    assert not [q for q in ctx.captured_queries if q["sql"].lstrip().startswith(ESCRITAS)]
