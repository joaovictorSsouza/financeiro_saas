"""Exportação das transações em CSV (abre direto no Excel e no Numbers em pt-BR)."""

import codecs
import csv
import datetime
import io

from rest_framework.exceptions import ValidationError

from apps.financas.datas import parse_mes, ultimo_dia
from apps.financas.models import Transacao

COLUNAS = ("Data", "Descrição", "Categoria", "Conta", "Tipo", "Valor")
MAX_DIAS = 366 * 5
# Uma célula que começa com estes caracteres vira fórmula na planilha (injeção de fórmula).
_INICIO_DE_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _data(valor: str, campo: str) -> datetime.date:
    try:
        return datetime.date.fromisoformat(valor)
    except ValueError as erro:
        raise ValidationError({campo: "Use o formato AAAA-MM-DD."}) from erro


def periodo_da_exportacao(params) -> tuple[datetime.date, datetime.date, str]:
    """(início, fim, nome do arquivo) a partir de `?mes=AAAA-MM` ou `?inicio=&fim=`."""
    if params.get("mes"):
        try:
            mes = parse_mes(params["mes"])
        except ValueError as erro:
            raise ValidationError({"mes": str(erro)}) from erro
        return mes, ultimo_dia(mes), f"transacoes_{mes:%Y-%m}.csv"
    if not (params.get("inicio") and params.get("fim")):
        raise ValidationError({"mes": "Informe o mês (AAAA-MM) ou o início e o fim."})
    inicio, fim = _data(params["inicio"], "inicio"), _data(params["fim"], "fim")
    if fim < inicio:
        raise ValidationError({"fim": "O fim deve ser depois do início."})
    if (fim - inicio).days > MAX_DIAS:
        raise ValidationError({"fim": "O período pode ter no máximo 5 anos."})
    return inicio, fim, f"transacoes_{inicio:%Y-%m-%d}_a_{fim:%Y-%m-%d}.csv"


def _texto(valor: str) -> str:
    valor = valor or ""
    return f"'{valor}" if valor.startswith(_INICIO_DE_FORMULA) else valor


def _reais(centavos: int) -> str:
    """-123456 → "-1234,56" (sem separador de milhar, para a planilha ler como número)."""
    sinal = "-" if centavos < 0 else ""
    inteiro, resto = divmod(abs(centavos), 100)
    return f"{sinal}{inteiro},{resto:02d}"


def _categoria(t: Transacao) -> str:
    if t.categoria is None:
        return ""
    if t.categoria.categoria_pai is not None:
        return f"{t.categoria.categoria_pai.nome} > {t.categoria.nome}"
    return t.categoria.nome


def gerar_csv(transacoes) -> bytes:
    """Bytes em UTF-8 com BOM e separador `;`. Valor negativo nas saídas."""
    saida = io.StringIO()
    escritor = csv.writer(saida, delimiter=";", lineterminator="\r\n")
    escritor.writerow(COLUNAS)
    for t in transacoes:
        e_saida = t.tipo == Transacao.Tipo.SAIDA
        escritor.writerow(
            (
                f"{t.data:%d/%m/%Y}",
                _texto(t.descricao),
                _texto(_categoria(t)),
                _texto(t.conta.nome),
                "Saída" if e_saida else "Entrada",
                _reais(-t.valor_centavos if e_saida else t.valor_centavos),
            )
        )
    return codecs.BOM_UTF8 + saida.getvalue().encode("utf-8")
