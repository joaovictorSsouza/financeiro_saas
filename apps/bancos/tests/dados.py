"""Dados de teste no formato da API da Pluggy (baseados nos exemplos de docs.pluggy.ai).

Os ids de categoria além dos que a doc mostra (01010000, 05000000, 05080000, 19050000) são
ilustrativos. Números viram Decimal, como no cliente real.
"""

import copy
import json
from decimal import Decimal
from pathlib import Path

PASTA = Path(__file__).parent / "fixtures"
ITEM_ID = "7a1b3c5d-0000-4000-8000-000000000001"
CORRENTE = "acc-corrente-0001"
CARTAO = "acc-cartao-0001"


def carregar(nome: str):
    return json.loads((PASTA / f"{nome}.json").read_text(), parse_float=Decimal)


def item(**extra) -> dict:
    return {**carregar("item"), **extra}


def contas() -> list[dict]:
    return carregar("contas")["results"]


def transacoes(conta: str) -> list[dict]:
    nome = "transacoes_corrente" if conta == CORRENTE else "transacoes_cartao"
    return carregar(nome)["results"]


def categorias() -> list[dict]:
    return carregar("categorias")["results"]


class FakeCliente:
    """Substitui o ClientePluggy na sincronização (nenhuma chamada de rede)."""

    def __init__(self, item_dados=None, contas_dados=None, transacoes_por_conta=None):
        self.item = item_dados if item_dados is not None else item()
        self.contas = contas_dados if contas_dados is not None else contas()
        self.transacoes = (
            transacoes_por_conta
            if transacoes_por_conta is not None
            else {CORRENTE: transacoes(CORRENTE), CARTAO: transacoes(CARTAO)}
        )
        self.categorias = categorias()
        self.erros_por_conta: dict[str, Exception] = {}
        self.erro_item: Exception | None = None
        self.chamadas: list[tuple] = []
        self.itens_apagados: list[str] = []

    def obter_item(self, item_id):
        self.chamadas.append(("obter_item", item_id))
        if self.erro_item:
            raise self.erro_item
        return copy.deepcopy(self.item)

    def listar_contas(self, item_id):
        self.chamadas.append(("listar_contas", item_id))
        return copy.deepcopy(self.contas)

    def listar_categorias(self):
        return copy.deepcopy(self.categorias)

    def iterar_transacoes(self, account_id, data_inicio, data_fim=None):
        self.chamadas.append(("iterar_transacoes", account_id, data_inicio))
        if account_id in self.erros_por_conta:
            raise self.erros_por_conta[account_id]
        yield from copy.deepcopy(self.transacoes.get(account_id, []))

    def apagar_item(self, item_id):
        self.itens_apagados.append(item_id)

    def criar_connect_token(self, client_user_id, webhook_url=None, item_id=None):
        self.chamadas.append(("connect_token", client_user_id, webhook_url))
        return "connect-token-fake"

    def fechar(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None
