"""Conversão dos objetos da Pluggy para os campos do app `financas` (funções puras).

Sinal do `amount` (https://docs.pluggy.ai/en/docs/products/transactions):
- Cartão de crédito: positivo = gasto (aumenta a fatura); negativo = pagamento/crédito.
  O `type` do cartão não é confiável para o sentido (há exemplos CREDIT com valor
  positivo), então vale o sinal.
- Conta corrente/poupança: `type` DEBIT = saída, CREDIT = entrada (sem `type`, o sinal).
O valor gravado é sempre positivo, em centavos inteiros.
"""

import datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.utils import timezone

from apps.financas.models import ContaFinanceira, Transacao

TIPO_CONTA_CREDITO = "CREDIT"

TIPOS_CONTA = {
    "CHECKING_ACCOUNT": ContaFinanceira.Tipo.CORRENTE,
    "SAVINGS_ACCOUNT": ContaFinanceira.Tipo.POUPANCA,
    "CREDIT_CARD": ContaFinanceira.Tipo.CARTAO_CREDITO,
}


def decimal(valor) -> Decimal | None:
    if valor is None or valor == "":
        return None
    try:
        return Decimal(str(valor)) if not isinstance(valor, Decimal) else valor
    except InvalidOperation:
        return None


def centavos(valor) -> int | None:
    """Reais (Decimal/str/int) → centavos inteiros, arredondando meio para cima."""
    numero = decimal(valor)
    if numero is None:
        return None
    return int((numero * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def data_hora(valor: str | None) -> datetime.datetime | None:
    if not valor:
        return None
    try:
        dt = datetime.datetime.fromisoformat(valor.replace("Z", "+00:00"))
    except ValueError:
        return None
    if timezone.is_naive(dt):
        dt = dt.replace(tzinfo=datetime.UTC)
    return dt


def data_da_transacao(valor: str | None) -> datetime.date | None:
    """A Pluggy manda `date` em ISO 8601 UTC. Meia-noite UTC é só a data (usar como está,
    senão vira o dia anterior em São Paulo); com horário, converte para o fuso local."""
    dt = data_hora(valor)
    if dt is None:
        return None
    if (dt.hour, dt.minute, dt.second, dt.microsecond) == (0, 0, 0, 0):
        return dt.date()
    return timezone.localtime(dt).date()


def tipo_conta(conta_pluggy: dict) -> str:
    tipo = TIPOS_CONTA.get(conta_pluggy.get("subtype") or "")
    if tipo:
        return tipo
    if conta_pluggy.get("type") == TIPO_CONTA_CREDITO:
        return ContaFinanceira.Tipo.CARTAO_CREDITO
    if conta_pluggy.get("type") == "BANK":
        return ContaFinanceira.Tipo.CORRENTE
    return ContaFinanceira.Tipo.OUTRO


def campos_da_conta(conta_pluggy: dict, instituicao: str) -> dict:
    """Saldo: no cartão, `balance` é o valor usado (dívida) e vira saldo negativo."""
    credito = conta_pluggy.get("type") == TIPO_CONTA_CREDITO
    saldo = centavos(conta_pluggy.get("balance")) or 0
    dados_credito = conta_pluggy.get("creditData") or {}
    limite = centavos(dados_credito.get("creditLimit")) if credito else None
    nome = conta_pluggy.get("marketingName") or conta_pluggy.get("name") or "Conta"
    return {
        "nome": nome[:80],
        "tipo": tipo_conta(conta_pluggy),
        "instituicao": (instituicao or "")[:80],
        "saldo_centavos": -abs(saldo) if credito else saldo,
        "limite_centavos": limite if limite is None or limite >= 0 else None,
    }


def sentido(transacao_pluggy: dict, conta_credito: bool) -> str | None:
    valor = decimal(_valor_bruto(transacao_pluggy))
    if valor is None or valor == 0:
        return None
    if conta_credito:
        return Transacao.Tipo.SAIDA if valor > 0 else Transacao.Tipo.ENTRADA
    tipo = transacao_pluggy.get("type")
    if tipo == "DEBIT":
        return Transacao.Tipo.SAIDA
    if tipo == "CREDIT":
        return Transacao.Tipo.ENTRADA
    return Transacao.Tipo.SAIDA if valor < 0 else Transacao.Tipo.ENTRADA


def _valor_bruto(transacao_pluggy: dict):
    # Compra internacional: `amountInAccountCurrency` é o valor na moeda da conta (BRL).
    convertido = transacao_pluggy.get("amountInAccountCurrency")
    return convertido if convertido not in (None, "") else transacao_pluggy.get("amount")


def parcelas(transacao_pluggy: dict) -> tuple[int | None, int | None]:
    meta = transacao_pluggy.get("creditCardMetadata") or {}
    try:
        atual = int(meta["installmentNumber"]) if meta.get("installmentNumber") else None
        total = int(meta["totalInstallments"]) if meta.get("totalInstallments") else None
    except (TypeError, ValueError):
        return None, None
    if atual is None or total is None or not 1 <= atual <= total or total > 999:
        return None, None
    return atual, total


def campos_da_transacao(transacao_pluggy: dict, conta_credito: bool) -> dict | None:
    """Campos de `Transacao` vindos da Pluggy. None se não dá para importar (valor zero,
    sem data)."""
    tipo = sentido(transacao_pluggy, conta_credito)
    valor = centavos(_valor_bruto(transacao_pluggy))
    data = data_da_transacao(transacao_pluggy.get("date"))
    if tipo is None or not valor or data is None:
        return None
    descricao = (transacao_pluggy.get("description") or "").strip() or "Transação"
    original = (transacao_pluggy.get("descriptionRaw") or "").strip() or descricao
    atual, total = parcelas(transacao_pluggy)
    status = (
        Transacao.Status.PENDENTE
        if transacao_pluggy.get("status") == "PENDING"
        else Transacao.Status.POSTADA
    )
    return {
        "data": data,
        "descricao": descricao[:255],
        "descricao_original": original,
        "valor_centavos": abs(valor),
        "tipo": tipo,
        "parcela_atual": atual,
        "total_parcelas": total,
        "status": status,
        "pluggy_categoria_id": (transacao_pluggy.get("categoryId") or "")[:16],
    }
