"""Medição de tempo por requisição (Server-Timing e log das lentas) e respostas da API sem
cache."""

import logging
import time

from django.conf import settings
from django.db import connections
from django.utils.cache import add_never_cache_headers

logger = logging.getLogger("apps.desempenho")


class _ContadorDeQueries:
    """`execute_wrapper` do Django: conta as queries e soma o tempo gasto no banco
    (inclui a ida e volta na rede, que é o que importa com o banco longe)."""

    def __init__(self):
        self.queries = 0
        self.segundos = 0.0

    def __call__(self, execute, sql, params, many, context):
        inicio = time.perf_counter()
        try:
            return execute(sql, params, many, context)
        finally:
            self.segundos += time.perf_counter() - inicio
            self.queries += 1


def rota(request) -> str:
    """O padrão da URL (ex.: `api/v1/transacoes/<pk>/`), nunca o path real: sem ids, sem
    query string e sem o segredo do webhook."""
    match = getattr(request, "resolver_match", None)
    return match.route if match and match.route else "(nao resolvida)"


class TempoRequisicaoMiddleware:
    """Mede cada requisição e devolve `Server-Timing: total;dur=..., db;dur=...;desc="N
    queries"` (aparece no DevTools e no Web Inspector do Safari). Acima de
    `LOG_REQUISICAO_LENTA_MS`, loga método, rota, status, tempos e número de queries, sem
    nenhum dado do usuário."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        contador = _ContadorDeQueries()
        inicio = time.perf_counter()
        with connections["default"].execute_wrapper(contador):
            response = self.get_response(request)
        total_ms = (time.perf_counter() - inicio) * 1000
        db_ms = contador.segundos * 1000

        response["Server-Timing"] = (
            f'total;dur={total_ms:.1f}, db;dur={db_ms:.1f};desc="{contador.queries} queries"'
        )
        if total_ms > settings.LOG_REQUISICAO_LENTA_MS:
            logger.warning(
                "Requisição lenta: %s %s %s em %.0f ms (banco %.0f ms, %s queries)",
                request.method,
                rota(request),
                response.status_code,
                total_ms,
                db_ms,
                contador.queries,
                extra={
                    "metodo": request.method,
                    "rota": rota(request),
                    "status": response.status_code,
                    "total_ms": round(total_ms),
                    "db_ms": round(db_ms),
                    "queries": contador.queries,
                },
            )
        return response


class SemCacheNaApiMiddleware:
    """Nenhuma resposta de `/api/` é guardada pelo navegador nem por proxies: com
    `Cache-Control: no-store` (e `private`), o Safari do PWA nunca reaproveita uma leitura
    antiga depois de uma escrita. Quem guarda dados no app é o TanStack Query.

    `add_never_cache_headers` do Django: `max-age=0, no-cache, no-store, must-revalidate,
    private` e `Expires` no passado."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            add_never_cache_headers(response)
        return response
