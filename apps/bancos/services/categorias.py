"""Categorias da Pluggy: mapeamento para as categorias do usuário e ignoradas automáticas.

A Pluggy categoriza cada transação (`category` = nome em inglês, `categoryId` = 8 dígitos,
p.ex. "05080000" = "Transfer - TED", filha de "05000000" = "Transfers"). A doc não lista
os ids de todas as categorias, então o mapeamento padrão casa por palavras do nome (e do
nome da categoria pai, vindo de `GET /categories`). A categorização da Pluggy pode virar
recurso pago: sem `category`, nada disto se aplica e a sincronização segue normal.
"""

import re
from functools import cache

from apps.financas.models import Categoria, Transacao
from apps.financas.services.regras import aplicar_regras, regras_do_usuario
from apps.financas.services.texto import normalizar

from ..models import MapeamentoCategoriaPluggy

# (palavras no nome normalizado da categoria Pluggy + pai, nome da nossa categoria padrão).
# A primeira que casar vence: as mais específicas vêm antes.
MAPEAMENTO_PADRAO: list[tuple[tuple[str, ...], str]] = [
    (("salary", "salario", "pro-labore", "pro labore"), "Salário"),
    (("groceries", "supermarket", "supermercado", "mercado"), "Mercado"),
    (("food delivery", "delivery"), "Delivery"),
    (("eating out", "restaurant", "food and drinks", "bars", "restaurante"), "Restaurante"),
    (
        (
            "video streaming",
            "music streaming",
            "streaming",
            "digital services",
            "subscription",
            "assinatura",
        ),
        "Assinaturas",
    ),
    (
        (
            "taxi",
            "ride-hailing",
            "public transportation",
            "gas station",
            "parking",
            "toll",
            "car rental",
            "vehicle",
            "transportation",
            "transporte",
        ),
        "Transporte",
    ),
    (
        ("pharmacy", "hospital", "clinic", "dentist", "health", "farmacia", "saude"),
        "Saúde",
    ),
    (("school", "university", "course", "education", "educacao"), "Educação"),
    (
        (
            "rent",
            "housing",
            "utilities",
            "electricity",
            "water",
            "internet",
            "telecommunications",
            "mobile",
            "mortgage",
            "moradia",
            "aluguel",
        ),
        "Moradia",
    ),
    (
        (
            "leisure",
            "entertainment",
            "cinema",
            "theater",
            "concert",
            "tickets",
            "travel",
            "lodging",
            "lazer",
            "viagem",
        ),
        "Lazer",
    ),
    (
        (
            "shopping",
            "clothing",
            "electronics",
            "houseware",
            "pet",
            "bookstore",
            "compras",
        ),
        "Compras",
    ),
    (
        (
            "income",
            "retirement",
            "government aid",
            "dividend",
            "proceeds interest",
            "non-recurring income",
            "receita",
        ),
        "Outras receitas",
    ),
]

# Ignoradas automáticas: dinheiro que só muda de lugar entre contas do próprio titular.
PALAVRAS_IGNORAR = ("same person transfer", "credit card payment")
OPERACOES_IGNORAR = {"PAGAMENTO_FATURA"}


def _texto_da_categoria(nome: str, pai: str = "") -> str:
    return normalizar(f"{nome} | {pai}")


@cache
def _padrao_palavra(palavra: str) -> re.Pattern:
    # Palavra inteira: "rent" não casa com "current", nem "pet" com "competition".
    return re.compile(rf"(?<![a-z0-9]){re.escape(palavra)}(?![a-z0-9])")


def _contem(texto: str, palavras) -> bool:
    return any(_padrao_palavra(p).search(texto) for p in palavras)


def nome_padrao(nome_pluggy: str, pai: str = "") -> str | None:
    """Nome da nossa categoria padrão para uma categoria da Pluggy (None = sem mapeamento)."""
    texto = _texto_da_categoria(nome_pluggy, pai)
    if not texto.strip(" |") or _contem(texto, PALAVRAS_IGNORAR):
        return None
    for palavras, nome in MAPEAMENTO_PADRAO:
        if _contem(texto, palavras):
            return nome
    return None


def deve_ignorar(transacao_pluggy: dict, pai: str = "") -> bool:
    """Pagamento de fatura e transferência entre contas do mesmo titular."""
    if (transacao_pluggy.get("operationType") or "") in OPERACOES_IGNORAR:
        return True
    texto = _texto_da_categoria(transacao_pluggy.get("category") or "", pai)
    return _contem(texto, PALAVRAS_IGNORAR)


class Categorizador:
    """Resolve a categoria das transações importadas de um usuário (com cache)."""

    def __init__(self, usuario, pais: dict[str, str] | None = None):
        """`pais`: {id da categoria Pluggy: nome da categoria pai} (de `GET /categories`)."""
        self.usuario = usuario
        self.pais = pais or {}
        self._mapeamentos: dict[str, MapeamentoCategoriaPluggy] = {
            m.categoria_pluggy_id: m
            for m in MapeamentoCategoriaPluggy.objects.filter(usuario=usuario).select_related(
                "categoria"
            )
        }
        self._categorias_padrao: dict[str, Categoria] | None = None
        self._regras = None

    def pai(self, categoria_pluggy_id: str) -> str:
        return self.pais.get(categoria_pluggy_id, "")

    def _padrao(self, nome: str) -> Categoria | None:
        if self._categorias_padrao is None:
            self._categorias_padrao = {}
            for c in Categoria.objects.filter(usuario=self.usuario, ativa=True).order_by(
                "categoria_pai", "criado_em"
            ):
                self._categorias_padrao.setdefault(c.nome, c)
        return self._categorias_padrao.get(nome)

    def mapeamento(self, categoria_id: str, nome: str) -> MapeamentoCategoriaPluggy | None:
        """O mapeamento do usuário para a categoria Pluggy, criando o padrão na 1ª vez."""
        if not categoria_id:
            return None
        existente = self._mapeamentos.get(categoria_id)
        if existente:
            if nome and not existente.categoria_pluggy_nome:
                existente.categoria_pluggy_nome = nome[:120]
                existente.save(update_fields=["categoria_pluggy_nome", "atualizado_em"])
            return existente
        nome_nosso = nome_padrao(nome, self.pai(categoria_id))
        novo, _ = MapeamentoCategoriaPluggy.objects.get_or_create(
            usuario=self.usuario,
            categoria_pluggy_id=categoria_id,
            defaults={
                "categoria_pluggy_nome": (nome or "")[:120],
                "categoria": self._padrao(nome_nosso) if nome_nosso else None,
                "padrao": True,
            },
        )
        self._mapeamentos[categoria_id] = novo
        return novo

    def categoria(self, transacao: Transacao, nome_pluggy: str) -> Categoria | None:
        """Regras do usuário primeiro; sem regra, o mapeamento; senão, sem categoria."""
        if self._regras is None:
            self._regras = regras_do_usuario(self.usuario)
        teste = Transacao(
            usuario=self.usuario,
            tipo=transacao.tipo,
            descricao=transacao.descricao,
            descricao_original=transacao.descricao_original,
        )
        regra = aplicar_regras(teste, regras=self._regras, salvar=False)
        if regra:
            return regra.categoria
        mapeamento = self.mapeamento(transacao.pluggy_categoria_id, nome_pluggy)
        categoria = mapeamento.categoria if mapeamento else None
        if categoria is None or not categoria.ativa:
            return None
        if transacao.tipo == Transacao.Tipo.SAIDA and categoria.tipo == Categoria.Tipo.RECEITA:
            return None  # saída com categoria de receita é inválida
        return categoria


def reaplicar_mapeamento(mapeamento: MapeamentoCategoriaPluggy) -> int:
    """Depois que o usuário troca um mapeamento: recategoriza as transações importadas
    com aquela categoria Pluggy que não têm categoria manual (as regras continuam valendo
    antes do mapeamento). Retorna quantas mudaram."""
    from apps.financas.services.transacoes import atualizar_transacao

    categorizador = Categorizador(mapeamento.usuario)
    alteradas = 0
    transacoes = Transacao.objects.filter(
        usuario=mapeamento.usuario,
        pluggy_categoria_id=mapeamento.categoria_pluggy_id,
        categoria_definida_manualmente=False,
        dividida=False,
        transacao_pai__isnull=True,
    )
    for t in transacoes:
        nova = categorizador.categoria(t, mapeamento.categoria_pluggy_nome)
        if (nova.pk if nova else None) != t.categoria_id:
            atualizar_transacao(t, pelo_usuario=False, casar=False, categoria=nova)
            alteradas += 1
    return alteradas
