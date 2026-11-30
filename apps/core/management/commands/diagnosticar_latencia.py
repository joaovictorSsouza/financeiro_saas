"""Mede a latência até o banco e o custo dos endpoints principais, sem imprimir dados.

Uso (Console do Easypanel): `python manage.py diagnosticar_latencia`.
"""

import os
import re
import statistics
import time

from django.conf import settings
from django.core.management.base import BaseCommand
from django.core.signals import request_finished, request_started
from django.db import close_old_connections, connection, connections
from rest_framework.test import APIClient

from apps.core.middleware import _ContadorDeQueries

ENDPOINTS = (
    "/api/v1/dashboard/resumo/",
    "/api/v1/dashboard/evolucao/",
    "/api/v1/transacoes/?page_size=100",
    "/api/v1/ocorrencias/?page_size=200",
    "/api/v1/contas/?page_size=200",
)
REPETICOES_SELECT = 10
REPETICOES_ENDPOINT = 4


def _ms(segundos: float) -> str:
    return f"{segundos * 1000:.1f} ms"


def regiao_do_host(host: str) -> str:
    """Só a região do pooler do Supabase (ex.: `sa-east-1`); nunca o host inteiro, que tem
    a referência do projeto."""
    achado = re.search(r"(?:aws|gcp|fly)-\d+-([a-z]{2}-[a-z]+-\d)", host or "")
    if achado:
        return achado.group(1)
    if host in ("localhost", "127.0.0.1", "postgres", "db"):
        return f"local ({host})"
    return "desconhecida (host fora do padrão do Supabase)"


class Command(BaseCommand):
    help = "Mede a ida e volta ao banco, o reuso de conexões e o custo dos endpoints."

    def handle(self, *args, **opcoes):
        self._configuracao()
        self._conexao_nova()
        self._select_1()
        self._reuso()
        self._endpoints()

    # --- partes -------------------------------------------------------------------

    def _titulo(self, texto):
        self.stdout.write(self.style.MIGRATE_HEADING(f"\n== {texto}"))

    def _configuracao(self):
        self._titulo("Configuração")
        banco = settings.DATABASES["default"]
        self.stdout.write(f"Região do banco: {regiao_do_host(banco.get('HOST', ''))}")
        self.stdout.write(f"Porta: {banco.get('PORT') or '5432'}")
        self.stdout.write(f"CONN_MAX_AGE: {banco.get('CONN_MAX_AGE')}")
        self.stdout.write(f"CONN_HEALTH_CHECKS: {banco.get('CONN_HEALTH_CHECKS')}")
        workers = os.environ.get("GUNICORN_WORKERS", "(padrão)")
        threads = os.environ.get("GUNICORN_THREADS", "1")
        self.stdout.write(f"Gunicorn: GUNICORN_WORKERS={workers}, GUNICORN_THREADS={threads}")

    def _conexao_nova(self):
        self._titulo("Conexão nova (TCP + TLS + autenticação)")
        tempos = []
        for _ in range(3):
            connection.close()
            inicio = time.perf_counter()
            connection.ensure_connection()
            tempos.append(time.perf_counter() - inicio)
        self.stdout.write(
            f"mín {_ms(min(tempos))} | média {_ms(statistics.mean(tempos))} | "
            f"máx {_ms(max(tempos))}"
        )

    def _select_1(self):
        self._titulo(f"SELECT 1 ({REPETICOES_SELECT}x, conexão aberta)")
        tempos = []
        with connection.cursor() as cursor:
            for _ in range(REPETICOES_SELECT):
                inicio = time.perf_counter()
                cursor.execute("SELECT 1")
                cursor.fetchone()
                tempos.append(time.perf_counter() - inicio)
        self.stdout.write(
            f"mín {_ms(min(tempos))} | média {_ms(statistics.mean(tempos))} | "
            f"máx {_ms(max(tempos))}"
        )
        self.stdout.write(
            "Cada query de um endpoint custa pelo menos o mínimo acima: é a ida e volta "
            "até o banco."
        )

    def _pid(self) -> int:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_backend_pid()")
            return cursor.fetchone()[0]

    def _reuso(self):
        """Simula o ciclo de duas requisições (os sinais que o Django dispara em cada uma) e
        compara o processo do Postgres atendendo."""
        self._titulo("Reuso de conexão entre requisições")
        pids = []
        for _ in range(2):
            request_started.send(sender=self.__class__)
            pids.append(self._pid())
            request_finished.send(sender=self.__class__)
        close_old_connections()
        if pids[0] == pids[1]:
            self.stdout.write(self.style.SUCCESS("Reaproveitada: as duas usaram a mesma conexão."))
        else:
            self.stdout.write(
                self.style.WARNING(
                    "NÃO reaproveitada: cada requisição abriu uma conexão nova "
                    "(confira DB_CONN_MAX_AGE > 0)."
                )
            )

    def _endpoints(self):
        from apps.accounts.models import Usuario

        self._titulo(f"Endpoints (primeiro usuário, {REPETICOES_ENDPOINT}x cada)")
        usuario = Usuario.objects.filter(is_active=True).order_by("criado_em").first()
        if usuario is None:
            self.stdout.write("Nenhum usuário ativo: nada a medir.")
            return
        cliente = APIClient()
        cliente.force_authenticate(usuario)
        host = next((h for h in settings.ALLOWED_HOSTS if h and "*" not in h), "localhost")
        host = host.lstrip(".")
        for path in ENDPOINTS:
            medidas = []
            for _ in range(REPETICOES_ENDPOINT):
                contador = _ContadorDeQueries()
                inicio = time.perf_counter()
                with connections["default"].execute_wrapper(contador):
                    resposta = cliente.get(path, HTTP_HOST=host, secure=True)
                medidas.append((time.perf_counter() - inicio, contador.segundos, contador.queries))
            # A 1ª leitura de um mês ainda não preparado gera as ocorrências e casa (escreve
            # no banco); as seguintes mostram o custo de sempre. Por isso, separadas.
            primeira, seguintes = medidas[0], medidas[1:]
            total = statistics.mean(m[0] for m in seguintes)
            banco = statistics.mean(m[1] for m in seguintes)
            queries = max(m[2] for m in seguintes)
            extra = (
                f" | 1ª leitura: {_ms(primeira[0])}, {primeira[2]} queries"
                if primeira[2] != queries
                else ""
            )
            self.stdout.write(
                f"{path.split('?')[0]:30} {resposta.status_code} | total {_ms(total)} | "
                f"banco {_ms(banco)} | {queries} queries{extra}"
            )
        self.stdout.write(
            "Sem a autenticação JWT (+1 query por requisição real) e sem a rede até o app. "
            "A '1ª leitura' só aparece quando difere: é o preparo de um mês ainda não lido "
            "(gera as ocorrências e casa), que acontece uma vez por mês e usuário."
        )
