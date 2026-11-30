from django.db import transaction
from django.db.models import Count

from apps.financas.models import Categoria

# (nome, ícone, cor, subcategorias). Ícones são nomes de SF Symbols, usados pelo PWA. As cores
# são a paleta do design (docs/design/telas/), com contraste no tema escuro; a subcategoria
# usa a cor da pai.
CATEGORIAS_PADRAO_GASTO = [
    ("Moradia", "house", "#C6F36B", []),
    (
        "Alimentação",
        "fork.knife",
        "#F3C96B",
        [
            ("Mercado", "cart", "#F3C96B"),
            ("Restaurante", "fork.knife", "#F3C96B"),
            ("Delivery", "bag", "#F3C96B"),
        ],
    ),
    ("Transporte", "car", "#6BC4F3", []),
    ("Saúde", "cross.case", "#FF8A6B", []),
    ("Lazer", "gamecontroller", "#B79BFF", []),
    ("Compras", "bag", "#F39BCF", []),
    ("Assinaturas", "repeat", "#8FA2FF", []),
    ("Educação", "book", "#6BE3C4", []),
    ("Outros", "ellipsis.circle", "#8C97A2", []),
]
CATEGORIAS_PADRAO_RECEITA = [
    ("Salário", "banknote", "#C6F36B", []),
    # "Outros" já existe como gasto e a unicidade é por (usuario, nome, categoria_pai).
    ("Outras receitas", "ellipsis.circle", "#8FD36B", []),
]


@transaction.atomic
def criar_categorias_padrao(usuario) -> int:
    """Cria as categorias padrão que faltam para o usuário. Idempotente: não mexe nas
    que já existem (nem nas que o usuário renomeou). Retorna quantas foram criadas."""
    criadas = 0
    for tipo, lista in (
        (Categoria.Tipo.GASTO, CATEGORIAS_PADRAO_GASTO),
        (Categoria.Tipo.RECEITA, CATEGORIAS_PADRAO_RECEITA),
    ):
        for nome, icone, cor, filhas in lista:
            pai, nova = _obter_ou_criar(usuario, nome, tipo, icone, cor, None)
            criadas += nova
            for nome_f, icone_f, cor_f in filhas:
                criadas += _obter_ou_criar(usuario, nome_f, tipo, icone_f, cor_f, pai)[1]
    return criadas


def _obter_ou_criar(usuario, nome, tipo, icone, cor, pai):
    return Categoria.objects.get_or_create(
        usuario=usuario,
        nome=nome,
        categoria_pai=pai,
        defaults={"tipo": tipo, "icone": icone, "cor": cor},
    )


def _plural(n: int, singular: str, plural: str) -> str:
    return f"{n} {singular if n == 1 else plural}"


def mensagem_categoria_em_uso(categoria: Categoria) -> str | None:
    """Mensagem do 409 se a categoria (ou uma subcategoria) está em uso; senão None.
    Uma query."""
    uso = Categoria.objects.filter(pk=categoria.pk).aggregate(
        transacoes=Count("transacoes", distinct=True),
        recorrencias=Count("recorrencias", distinct=True),
        subcategorias=Count("subcategorias", distinct=True),
    )
    partes = []
    if uso["transacoes"]:
        partes.append(_plural(uso["transacoes"], "transação", "transações"))
    if uso["recorrencias"]:
        partes.append(_plural(uso["recorrencias"], "conta fixa", "contas fixas"))
    if uso["subcategorias"]:
        partes.append(_plural(uso["subcategorias"], "subcategoria", "subcategorias"))
    if not partes:
        return None
    lista = partes[0] if len(partes) == 1 else f"{', '.join(partes[:-1])} e {partes[-1]}"
    return f"Esta categoria tem {lista}. Desative-a em vez de apagar."
