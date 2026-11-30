import re
import unicodedata

_ESPACOS = re.compile(r"\s+")


def normalizar(texto: str) -> str:
    """Minúsculas, sem acentos e com espaços colapsados (para comparar descrições)."""
    decomposto = unicodedata.normalize("NFKD", texto or "")
    sem_acentos = "".join(c for c in decomposto if not unicodedata.combining(c))
    return _ESPACOS.sub(" ", sem_acentos.casefold()).strip()


# Números, datas e símbolos que variam a cada compra (ex.: "UBER *TRIP 12/03 4521").
_RUIDO = re.compile(r"[\d*#/\\.,:;\-_]+")


def chave_da_descricao(texto: str, tamanho: int = 60) -> str:
    """Descrição normalizada (como nas regras) e sem o ruído que muda a cada compra: agrupa
    "UBER *TRIP 12/03" e "Uber trip" na mesma chave."""
    return " ".join(_RUIDO.sub(" ", normalizar(texto)).split())[:tamanho].strip()
