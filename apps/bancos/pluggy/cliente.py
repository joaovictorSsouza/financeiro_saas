"""Cliente HTTP da API da Pluggy (https://docs.pluggy.ai).

- Autenticação: `POST /auth` com clientId/clientSecret devolve uma api key válida por 2 h,
  enviada no header `X-API-KEY`. A key fica em memória (por processo) até 10 min antes de
  vencer. Não vai para o cache do banco: ela dá acesso total à aplicação.
- Retry com backoff em 429, 5xx e erros de rede (respeita `Retry-After`).
- Paginação: contas por página (`page`/`totalPages`); transações pelo cursor do
  `GET /v2/transactions` (`next`). O `GET /transactions` v1 sai do ar em 31/12/2026.
- Números do JSON viram `Decimal` (nunca float).
- Nada de credencial, api key ou corpo de resposta em logs e mensagens de erro.
"""

import datetime
import json
import logging
import random
import threading
import time
from collections.abc import Callable, Iterator
from decimal import Decimal

import httpx
from django.conf import settings

logger = logging.getLogger(__name__)

VALIDADE_API_KEY = datetime.timedelta(hours=2)
MARGEM_API_KEY = datetime.timedelta(minutes=10)
TENTATIVAS = 4
ESPERA_MAXIMA = 60.0
STATUS_COM_RETRY = {429, 500, 502, 503, 504}


class ErroPluggy(Exception):
    """Erro ao falar com a Pluggy. `codigo` é curto e seguro para log (sem segredos)."""

    codigo = "ERRO_PLUGGY"

    def __init__(self, mensagem: str, status: int | None = None, codigo: str | None = None):
        super().__init__(mensagem)
        self.status = status
        if codigo:
            self.codigo = codigo


class SegredoExpirado(ErroPluggy):
    """401 CLIENT_SECRET_EXPIRED: o client_secret (válido por 180 dias) venceu."""

    codigo = "CLIENT_SECRET_EXPIRED"


class CredenciaisInvalidas(ErroPluggy):
    codigo = "CREDENCIAIS_INVALIDAS"


class NaoEncontrado(ErroPluggy):
    codigo = "NAO_ENCONTRADO"


class PluggyNaoConfigurada(ErroPluggy):
    codigo = "PLUGGY_NAO_CONFIGURADA"


# Cache da api key por processo: {(base_url, client_id): (api_key, expira_em)}.
_cache_api_key: dict[tuple[str, str], tuple[str, datetime.datetime]] = {}
_trava_api_key = threading.RLock()  # reentrante: /auth pode limpar o cache


def limpar_cache_api_key() -> None:
    with _trava_api_key:
        _cache_api_key.clear()


def _agora() -> datetime.datetime:
    return datetime.datetime.now(datetime.UTC)


class ClientePluggy:
    def __init__(
        self,
        client_id: str | None = None,
        client_secret: str | None = None,
        base_url: str | None = None,
        timeout: float | None = None,
        tentativas: int = TENTATIVAS,
        dormir: Callable[[float], None] = time.sleep,
        transport: httpx.BaseTransport | None = None,
    ):
        self._client_id = client_id if client_id is not None else settings.PLUGGY_CLIENT_ID
        self._client_secret = (
            client_secret if client_secret is not None else settings.PLUGGY_CLIENT_SECRET
        )
        self.base_url = (base_url or settings.PLUGGY_API_URL).rstrip("/")
        self.tentativas = max(1, tentativas)
        self._dormir = dormir
        self._http = httpx.Client(
            base_url=self.base_url,
            timeout=httpx.Timeout(timeout or settings.PLUGGY_TIMEOUT),
            headers={"Accept": "application/json", "User-Agent": "financeiro-api"},
            transport=transport,
        )

    def __repr__(self) -> str:  # nunca mostrar credenciais
        return f"<ClientePluggy {self.base_url}>"

    def fechar(self) -> None:
        self._http.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.fechar()

    # --- Autenticação ---------------------------------------------------------------

    def _chave_cache(self) -> tuple[str, str]:
        return (self.base_url, self._client_id)

    def _api_key(self, renovar: bool = False) -> str:
        if not self._client_id or not self._client_secret:
            raise PluggyNaoConfigurada("PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET não definidos.")
        with _trava_api_key:
            em_cache = _cache_api_key.get(self._chave_cache())
            if em_cache and not renovar and em_cache[1] - MARGEM_API_KEY > _agora():
                return em_cache[0]
            resposta = self._enviar(
                "POST",
                "/auth",
                json={"clientId": self._client_id, "clientSecret": self._client_secret},
                autenticado=False,
            )
            api_key = resposta.get("apiKey")
            if not api_key:
                raise ErroPluggy("Resposta do /auth sem apiKey.", status=200)
            _cache_api_key[self._chave_cache()] = (api_key, _agora() + VALIDADE_API_KEY)
            return api_key

    # --- HTTP -------------------------------------------------------------------------

    def _espera(self, tentativa: int, resposta: httpx.Response | None) -> float:
        if resposta is not None:
            try:
                return min(float(resposta.headers.get("Retry-After", "")), ESPERA_MAXIMA)
            except ValueError:
                pass
        return min(2**tentativa + random.uniform(0, 0.5), ESPERA_MAXIMA)  # noqa: S311

    def _enviar(self, metodo, caminho, params=None, json=None, autenticado=True) -> dict:
        renovou_key = False
        tentativa = 0
        while True:
            headers = {"X-API-KEY": self._api_key()} if autenticado else {}
            try:
                resposta = self._http.request(
                    metodo, caminho, params=params, json=json, headers=headers
                )
            except httpx.TransportError as erro:
                tentativa += 1
                if tentativa >= self.tentativas:
                    raise ErroPluggy(
                        f"Falha de rede ao chamar a Pluggy: {type(erro).__name__}"
                    ) from erro
                self._dormir(self._espera(tentativa, None))
                continue

            status = resposta.status_code
            if status in STATUS_COM_RETRY:
                tentativa += 1
                if tentativa >= self.tentativas:
                    raise ErroPluggy(
                        f"A Pluggy respondeu {status} em {metodo} {_rota(caminho)}.", status=status
                    )
                logger.warning(
                    "Pluggy %s em %s %s; nova tentativa (%s).",
                    status,
                    metodo,
                    _rota(caminho),
                    tentativa,
                )
                self._dormir(self._espera(tentativa, resposta))
                continue

            if status == 401:
                if "CLIENT_SECRET_EXPIRED" in resposta.text:
                    limpar_cache_api_key()
                    raise SegredoExpirado(
                        "O client_secret da Pluggy venceu (180 dias). Gere outro no Dashboard.",
                        status=401,
                    )
                if autenticado and not renovou_key:
                    # A api key pode ter vencido antes do previsto: renova uma vez.
                    renovou_key = True
                    self._api_key(renovar=True)
                    continue
                raise CredenciaisInvalidas("A Pluggy recusou as credenciais (401).", status=401)

            if status == 404:
                raise NaoEncontrado(f"Não encontrado na Pluggy: {_rota(caminho)}.", status=404)
            if status >= 400:
                raise ErroPluggy(
                    f"A Pluggy respondeu {status} em {metodo} {_rota(caminho)}.",
                    status=status,
                    codigo=_codigo_erro(resposta),
                )
            if not resposta.content:
                return {}
            try:
                return _json(resposta.text)
            except ValueError as erro:
                raise ErroPluggy("Resposta da Pluggy não é JSON.", status=status) from erro

    # --- Endpoints --------------------------------------------------------------------

    def criar_connect_token(
        self,
        client_user_id: str,
        webhook_url: str | None = None,
        item_id: str | None = None,
    ) -> str:
        """Token para abrir o Pluggy Connect (vale 30 min). As opções vão dentro de
        `options`: na raiz, `clientUserId` é descartado em silêncio pela Pluggy."""
        opcoes: dict = {"clientUserId": client_user_id, "avoidDuplicates": True}
        if webhook_url:
            opcoes["webhookUrl"] = webhook_url
        corpo: dict = {"options": opcoes}
        if item_id:
            corpo["itemId"] = item_id
        resposta = self._enviar("POST", "/connect_token", json=corpo)
        token = resposta.get("accessToken")
        if not token:
            raise ErroPluggy("Resposta do /connect_token sem accessToken.")
        return token

    def obter_item(self, item_id: str) -> dict:
        return self._enviar("GET", f"/items/{item_id}")

    def apagar_item(self, item_id: str) -> None:
        self._enviar("DELETE", f"/items/{item_id}")

    def listar_contas(self, item_id: str) -> list[dict]:
        return list(self._paginas("/accounts", {"itemId": item_id}))

    def listar_categorias(self) -> list[dict]:
        return list(self._paginas("/categories", {}))

    def iterar_transacoes(
        self,
        account_id: str,
        data_inicio: datetime.date,
        data_fim: datetime.date | None = None,
    ) -> Iterator[dict]:
        """Transações da conta com `date` em [data_inicio, data_fim] (datas inclusivas),
        página por página pelo cursor `next` do `/v2/transactions`."""
        params = {"accountId": account_id, "dateFrom": data_inicio.isoformat()}
        if data_fim:
            params["dateTo"] = data_fim.isoformat()
        resposta = self._enviar("GET", "/v2/transactions", params=params)
        while True:
            yield from resposta.get("results") or []
            proximo = resposta.get("next")
            if not proximo:
                return
            # `next` é a query string inteira da próxima página ("?accountId=...&after=...").
            resposta = self._enviar("GET", "/v2/transactions" + _query(proximo))

    def _paginas(self, caminho: str, params: dict) -> Iterator[dict]:
        pagina = 1
        while True:
            resposta = self._enviar("GET", caminho, params={**params, "page": pagina})
            yield from resposta.get("results") or []
            total = int(resposta.get("totalPages") or 1)
            if pagina >= total:
                return
            pagina += 1


def _json(texto: str):
    return json.loads(texto, parse_float=Decimal)


def _query(proximo: str) -> str:
    proximo = proximo.strip()
    if proximo.startswith("http"):
        proximo = "?" + proximo.partition("?")[2]
    if not proximo.startswith("?"):
        proximo = "?" + proximo.lstrip("&")
    return proximo


def _rota(caminho: str) -> str:
    """Caminho sem query string (o cursor e os ids de conta não vão para o log)."""
    return caminho.split("?", 1)[0]


def _codigo_erro(resposta: httpx.Response) -> str | None:
    try:
        corpo = resposta.json()
    except ValueError:
        return None
    codigo = corpo.get("codeDescription") or corpo.get("code") if isinstance(corpo, dict) else None
    return str(codigo)[:40] if codigo else None
