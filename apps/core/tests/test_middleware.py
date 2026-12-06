import logging
import re

import pytest
from django.core.management import call_command

from apps.core.management.commands.diagnosticar_latencia import regiao_do_host

pytestmark = pytest.mark.django_db

SERVER_TIMING = re.compile(r'^total;dur=[\d.]+, db;dur=[\d.]+;desc="(\d+) queries"$')


def test_server_timing_em_toda_resposta(cliente_autenticado):
    resposta = cliente_autenticado.get("/api/v1/contas/")
    achado = SERVER_TIMING.match(resposta["Server-Timing"])
    assert achado, resposta["Server-Timing"]
    assert int(achado.group(1)) >= 1


def test_server_timing_tambem_no_health(api_client):
    assert SERVER_TIMING.match(api_client.get("/api/health/")["Server-Timing"])


def test_requisicao_lenta_vai_para_o_log_sem_dados(cliente_autenticado, settings, caplog):
    settings.LOG_REQUISICAO_LENTA_MS = -1  # tudo é "lento"
    with caplog.at_level(logging.WARNING, logger="apps.desempenho"):
        cliente_autenticado.get("/api/v1/transacoes/?busca=farmacia-secreta")
        conta = cliente_autenticado.post(
            "/api/v1/contas/", {"nome": "Conta X", "tipo": "corrente"}
        ).json()
        cliente_autenticado.get(f"/api/v1/contas/{conta['id']}/")
    registros = [r for r in caplog.records if r.name == "apps.desempenho"]
    assert len(registros) == 3
    texto = " ".join(r.getMessage() for r in registros)
    assert "farmacia" not in texto  # sem query string
    assert conta["id"] not in texto  # rota, não o path com o id
    assert "Conta X" not in texto
    detalhe = registros[2]
    assert detalhe.metodo == "GET" and detalhe.status == 200
    assert "<pk>" in detalhe.rota or "(?P<pk>" in detalhe.rota
    assert {"total_ms", "db_ms", "queries"} <= vars(detalhe).keys()


def test_rota_do_webhook_nao_mostra_o_segredo(api_client, settings, caplog):
    settings.LOG_REQUISICAO_LENTA_MS = -1
    settings.PLUGGY_WEBHOOK_SECRET = "segredo-que-nao-pode-vazar"
    with caplog.at_level(logging.WARNING, logger="apps.desempenho"):
        api_client.post("/api/v1/bancos/webhook/segredo-que-nao-pode-vazar/", {}, format="json")
    [registro] = [r for r in caplog.records if r.name == "apps.desempenho"]
    assert "segredo-que-nao-pode-vazar" not in registro.getMessage()


def test_requisicao_rapida_nao_loga(cliente_autenticado, settings, caplog):
    settings.LOG_REQUISICAO_LENTA_MS = 60_000
    with caplog.at_level(logging.WARNING, logger="apps.desempenho"):
        cliente_autenticado.get("/api/v1/contas/")
    assert not [r for r in caplog.records if r.name == "apps.desempenho"]


@pytest.mark.parametrize(
    ("host", "esperado"),
    [
        ("aws-0-sa-east-1.pooler.supabase.com", "sa-east-1"),
        ("aws-1-us-east-2.pooler.supabase.com", "us-east-2"),
        ("localhost", "local (localhost)"),
    ],
)
def test_regiao_do_host(host, esperado):
    assert regiao_do_host(host) == esperado


def test_regiao_de_host_desconhecido_nao_mostra_o_host():
    assert "meu-banco" not in regiao_do_host("meu-banco.exemplo.com")


@pytest.mark.django_db(transaction=True)
def test_diagnosticar_latencia_mede_sem_imprimir_dados(capsys):
    from apps.accounts.tests.factories import UsuarioFactory
    from apps.financas.tests.factories import ContaFinanceiraFactory, TransacaoFactory

    usuario = UsuarioFactory(email="dono@exemplo.com", nome="Fulano Secreto")
    conta = ContaFinanceiraFactory(usuario=usuario, nome="Conta Secreta")
    TransacaoFactory(usuario=usuario, conta=conta, descricao="Compra Secreta")
    call_command("diagnosticar_latencia")
    saida = capsys.readouterr().out
    for trecho in ("SELECT 1", "Reaproveitada", "/api/v1/dashboard/resumo/", "queries"):
        assert trecho in saida
    for segredo in ("dono@exemplo.com", "Fulano", "Secreta", str(usuario.pk)):
        assert segredo not in saida


# ---------------------------------------------------------------- sem cache na API


@pytest.mark.parametrize(
    "rota",
    [
        "/api/v1/contas/",
        "/api/v1/transacoes/",
        "/api/v1/dashboard/resumo/",
        "/api/v1/dashboard/analises/",
        "/api/v1/me/",
    ],
)
def test_get_da_api_nao_e_cacheado(cliente_autenticado, rota):
    resposta = cliente_autenticado.get(rota)
    assert resposta.status_code == 200
    diretivas = {d.strip() for d in resposta["Cache-Control"].split(",")}
    assert {"no-store", "no-cache", "private", "max-age=0"} <= diretivas
    assert "Expires" in resposta


def test_escritas_e_erros_da_api_tambem_sem_cache(cliente_autenticado, api_client):
    criada = cliente_autenticado.post("/api/v1/contas/", {"nome": "Conta X", "tipo": "corrente"})
    assert criada.status_code == 201
    assert "no-store" in criada["Cache-Control"]
    assert "no-store" in api_client.get("/api/v1/contas/")["Cache-Control"]  # 401
    assert "no-store" in api_client.get("/api/health/")["Cache-Control"]


def test_fora_da_api_nao_muda(api_client):
    resposta = api_client.get("/nao-existe/")
    assert "no-store" not in resposta.get("Cache-Control", "")
