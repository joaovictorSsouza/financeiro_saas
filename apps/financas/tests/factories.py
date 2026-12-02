import datetime

import factory

from apps.accounts.tests.factories import UsuarioFactory
from apps.financas.datas import vencimento_no_mes
from apps.financas.models import (
    Categoria,
    ContaFinanceira,
    Ocorrencia,
    Orcamento,
    Recorrencia,
    RegraCategoria,
    Transacao,
)


class CategoriaFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Categoria

    usuario = factory.SubFactory(UsuarioFactory)
    nome = factory.Sequence(lambda n: f"Categoria {n}")
    icone = "tag"
    cor = "#336699"
    tipo = Categoria.Tipo.GASTO


class ContaFinanceiraFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = ContaFinanceira

    usuario = factory.SubFactory(UsuarioFactory)
    nome = factory.Sequence(lambda n: f"Conta {n}")
    tipo = ContaFinanceira.Tipo.CORRENTE
    instituicao = "Banco Exemplo"
    saldo_centavos = 0

    @classmethod
    def _adjust_kwargs(cls, **kwargs):
        """Numa conta manual, `saldo_centavos=` é o saldo informado sem transações: vira a
        âncora (`saldo_inicial_centavos`). Na conta da Pluggy, é o saldo do banco."""
        if not kwargs.get("pluggy_account_id") and "saldo_inicial_centavos" not in kwargs:
            kwargs["saldo_inicial_centavos"] = kwargs.get("saldo_centavos", 0)
        return kwargs


class TransacaoFactory(factory.django.DjangoModelFactory):
    """Grava direto no banco (não passa pelo serviço, então não mexe no saldo)."""

    class Meta:
        model = Transacao

    usuario = factory.SubFactory(UsuarioFactory)
    conta = factory.SubFactory(ContaFinanceiraFactory, usuario=factory.SelfAttribute("..usuario"))
    data = factory.LazyFunction(datetime.date.today)
    descricao = factory.Sequence(lambda n: f"Compra {n}")
    valor_centavos = 1000
    tipo = Transacao.Tipo.SAIDA


class RegraCategoriaFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = RegraCategoria

    usuario = factory.SubFactory(UsuarioFactory)
    valor = "mercado"
    operador = RegraCategoria.Operador.CONTEM
    categoria = factory.SubFactory(CategoriaFactory, usuario=factory.SelfAttribute("..usuario"))
    prioridade = 0


# Cadastro das recorrências nos testes: no mês do "hoje" fixo (20/11/2026).
CADASTRO_PADRAO = datetime.datetime(2026, 11, 1, 12, tzinfo=datetime.UTC)


class RecorrenciaFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Recorrencia
        skip_postgeneration_save = True  # o hook grava direto (update)

    usuario = factory.SubFactory(UsuarioFactory)
    tipo = Recorrencia.Tipo.CONTA
    nome = factory.Sequence(lambda n: f"Conta fixa {n}")
    valor_previsto_centavos = 10_000
    dia_do_mes = 10
    categoria = factory.SubFactory(CategoriaFactory, usuario=factory.SelfAttribute("..usuario"))
    inicio = datetime.date(2026, 1, 1)

    @factory.post_generation
    def cadastrada_em(obj, create, extracted, **kwargs):
        """O "hoje" dos testes é novembro de 2026 (fixture `hoje`). Sem isto, `criado_em` seria
        o relógio real e, a partir de dezembro, o planejamento trataria novembro como
        histórico (meses antes do cadastro da recorrência). Passe `cadastrada_em=` para mudar."""
        if create:
            valor = extracted or CADASTRO_PADRAO
            Recorrencia.objects.filter(pk=obj.pk).update(criado_em=valor)
            obj.criado_em = valor


class OcorrenciaFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Ocorrencia

    recorrencia = factory.SubFactory(RecorrenciaFactory)
    usuario = factory.SelfAttribute("recorrencia.usuario")
    mes_referencia = datetime.date(2026, 11, 1)
    vencimento = factory.LazyAttribute(
        lambda o: vencimento_no_mes(o.mes_referencia, o.recorrencia.dia_do_mes)
    )
    valor_centavos = factory.SelfAttribute("recorrencia.valor_previsto_centavos")


class OrcamentoFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Orcamento

    usuario = factory.SubFactory(UsuarioFactory)
    categoria = factory.SubFactory(CategoriaFactory, usuario=factory.SelfAttribute("..usuario"))
    mes_referencia = datetime.date(2026, 11, 1)
    limite_centavos = 50_000
