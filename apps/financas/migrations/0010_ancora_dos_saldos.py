from django.db import migrations
from django.db.models import Case, F, Sum, Value, When
from django.db.models.functions import Coalesce


def _efeitos_por_conta(Transacao):
    """{conta_id: soma do efeito de todas as transações (sem as partes de divisão)}."""
    efeito = Case(
        When(tipo="entrada", then=F("valor_centavos")),
        default=-F("valor_centavos"),
    )
    linhas = (
        Transacao.objects.filter(transacao_pai__isnull=True)
        .values("conta_id")
        .annotate(total=Coalesce(Sum(efeito), Value(0)))
    )
    return {linha["conta_id"]: linha["total"] for linha in linhas}


def criar_ancoras(apps, schema_editor):
    """Contas manuais: até aqui, `saldo_centavos` era o saldo informado mais o efeito de
    todas as transações (inclusive as de data futura). A âncora é esse saldo menos todas
    as transações, de modo que:

        saldo de hoje = âncora + transações até hoje
                      = saldo antigo - transações com data futura (agora agendadas).

    Sem transação futura, o saldo de hoje não muda."""
    ContaFinanceira = apps.get_model("financas", "ContaFinanceira")
    Transacao = apps.get_model("financas", "Transacao")
    efeitos = _efeitos_por_conta(Transacao)
    for conta in ContaFinanceira.objects.filter(pluggy_account_id=""):
        conta.saldo_inicial_centavos = conta.saldo_centavos - efeitos.get(conta.pk, 0)
        conta.save(update_fields=["saldo_inicial_centavos"])


def desfazer_ancoras(apps, schema_editor):
    """Volta ao saldo armazenado: âncora + todas as transações."""
    ContaFinanceira = apps.get_model("financas", "ContaFinanceira")
    Transacao = apps.get_model("financas", "Transacao")
    efeitos = _efeitos_por_conta(Transacao)
    for conta in ContaFinanceira.objects.filter(pluggy_account_id=""):
        conta.saldo_centavos = conta.saldo_inicial_centavos + efeitos.get(conta.pk, 0)
        conta.save(update_fields=["saldo_centavos"])


class Migration(migrations.Migration):
    dependencies = [("financas", "0009_planejamento_mensal")]

    operations = [migrations.RunPython(criar_ancoras, desfazer_ancoras)]
