"""Nomes dos objetos e a política de retenção (funções puras, testadas sem rede).

Cada backup tem dois objetos com o mesmo carimbo de data e hora (UTC):
  diario/financeiro-2026-12-01T060000Z.sql.gz.age          o dump (pg_dump, gzip e age)
  diario/financeiro-2026-12-01T060000Z.contagens.json.age  as linhas por tabela (age)

Retenção: os 30 backups mais recentes e, dos últimos 12 meses (o atual incluído), o
primeiro de cada mês. O resto é apagado. Objetos com outro nome nunca são tocados.
"""

import re
from datetime import UTC, datetime

PREFIXO = "diario/"
SUFIXO_DUMP = ".sql.gz.age"
SUFIXO_CONTAGENS = ".contagens.json.age"
DIARIOS = 30
MESES = 12

_CHAVE = re.compile(
    r"^diario/financeiro-(\d{4}-\d{2}-\d{2}T\d{6}Z)(\.sql\.gz\.age|\.contagens\.json\.age)$"
)
_FORMATO = "%Y-%m-%dT%H%M%SZ"


def carimbo(agora: datetime) -> str:
    return agora.astimezone(UTC).strftime(_FORMATO)


def chaves_do_backup(agora: datetime) -> tuple[str, str]:
    base = f"{PREFIXO}financeiro-{carimbo(agora)}"
    return base + SUFIXO_DUMP, base + SUFIXO_CONTAGENS


def momento_da_chave(chave: str) -> datetime | None:
    casou = _CHAVE.match(chave)
    if not casou:
        return None
    return datetime.strptime(casou[1], _FORMATO).replace(tzinfo=UTC)


def chave_das_contagens(chave_dump: str) -> str:
    if not chave_dump.endswith(SUFIXO_DUMP):
        raise ValueError("Não é a chave de um dump.")
    return chave_dump[: -len(SUFIXO_DUMP)] + SUFIXO_CONTAGENS


def _mes(momento: datetime) -> tuple[int, int]:
    return momento.year, momento.month


def momentos_mantidos(momentos: set[datetime], agora: datetime) -> tuple[set, set]:
    """(diários mantidos, mensais mantidos), entre os carimbos existentes."""
    diarios = set(sorted(momentos, reverse=True)[:DIARIOS])
    ano, mes = _mes(agora.astimezone(UTC))
    ultimos_meses = set()
    for _ in range(MESES):
        ultimos_meses.add((ano, mes))
        ano, mes = (ano - 1, 12) if mes == 1 else (ano, mes - 1)
    primeiros: dict[tuple[int, int], datetime] = {}
    for momento in momentos:
        chave = _mes(momento)
        if chave in ultimos_meses and (chave not in primeiros or momento < primeiros[chave]):
            primeiros[chave] = momento
    return diarios, set(primeiros.values())


def chaves_para_apagar(chaves: list[str], agora: datetime) -> list[str]:
    momentos = {m for m in (momento_da_chave(c) for c in chaves) if m}
    diarios, mensais = momentos_mantidos(momentos, agora)
    mantidos = diarios | mensais
    return sorted(c for c in chaves if (m := momento_da_chave(c)) and m not in mantidos)
