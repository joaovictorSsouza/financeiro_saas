"""Serializers só de saída: documentam no OpenAPI o formato das respostas."""

from rest_framework import serializers

from apps.financas.services.orcamentos import Faixa

from .projecao import TIPOS_DE_MES

GRUPOS = ["contas_do_mes", "atrasadas", "gastos_futuros", "faturas", "a_receber", "outros"]


class ComparacaoSerializer(serializers.Serializer):
    anterior = serializers.IntegerField()
    diferenca = serializers.IntegerField()
    percentual = serializers.FloatField(allow_null=True)


class ComparacaoMesAnteriorSerializer(serializers.Serializer):
    receitas = ComparacaoSerializer()
    despesas = ComparacaoSerializer()


class GastoCategoriaSerializer(serializers.Serializer):
    categoria = serializers.UUIDField(allow_null=True)
    nome = serializers.CharField()
    icone = serializers.CharField()
    cor = serializers.CharField()
    realizado_centavos = serializers.IntegerField(
        help_text="Saídas até hoje - estornos + contas fixas marcadas como pagas sem transação."
    )
    previsto_centavos = serializers.IntegerField(
        help_text="Agendadas do mês + contas fixas não pagas do mês (zero em mês passado)."
    )
    total_centavos = serializers.IntegerField(help_text="Realizado + previsto.")
    percentual = serializers.FloatField(allow_null=True, help_text="Do total de todas.")


class ProximaContaSerializer(serializers.Serializer):
    ocorrencia = serializers.UUIDField()
    nome = serializers.CharField()
    vencimento = serializers.DateField()
    valor_centavos = serializers.IntegerField()
    categoria = serializers.UUIDField()


class OrcamentoResumoSerializer(serializers.Serializer):
    orcamento = serializers.UUIDField()
    categoria = serializers.UUIDField()
    nome = serializers.CharField()
    gasto_centavos = serializers.IntegerField(help_text="Realizado.")
    previsto_centavos = serializers.IntegerField()
    limite_centavos = serializers.IntegerField()
    restante_centavos = serializers.IntegerField(help_text="Limite - realizado.")
    percentual = serializers.FloatField(help_text="Realizado / limite: define a faixa.")
    percentual_com_previsto = serializers.FloatField()
    pode_estourar = serializers.BooleanField(help_text="Realizado + previsto passa do limite.")
    faixa = serializers.ChoiceField(
        choices=Faixa.CHOICES,
        help_text="Pelo realizado: normal, alerta (a partir de 80%) ou estourado (de 100%).",
    )


class MaiorGastoSerializer(serializers.Serializer):
    transacao = serializers.UUIDField()
    data = serializers.DateField()
    descricao = serializers.CharField()
    valor_centavos = serializers.IntegerField()
    categoria = serializers.UUIDField(allow_null=True)
    categoria_nome = serializers.CharField(allow_null=True)
    conta = serializers.UUIDField()


class AlertaSerializer(serializers.Serializer):
    tipo = serializers.CharField()
    mensagem = serializers.CharField()
    transacao = serializers.UUIDField(allow_null=True)
    conta = serializers.UUIDField(
        allow_null=True,
        required=False,
        default=None,
        help_text="Conta do alerta (ex.: lancamento_em_conta_inativa, para reativar).",
    )


class ConexaoBancariaSerializer(serializers.Serializer):
    conexao = serializers.UUIDField()
    instituicao = serializers.CharField()
    status = serializers.CharField()
    ultima_sincronizacao = serializers.DateTimeField(allow_null=True)
    consentimento_expira_em = serializers.DateTimeField(allow_null=True)


class DetalhamentoFimDoMesSerializer(serializers.Serializer):
    """saldo_inicio + receitas - contas_e_gastos - faturas + atrasadas_receitas -
    atrasadas_contas + outros = saldo_fim. Só contas que não são cartão (o cartão sai da
    conta quando a fatura vence)."""

    mes = serializers.DateField()
    tipo = serializers.ChoiceField(
        choices=TIPOS_DE_MES,
        help_text="real: mês passado (saldo de verdade no último dia); projetado: mês atual "
        "ou futuro.",
    )
    saldo_inicio = serializers.IntegerField(help_text="Fim do mês anterior (real ou projetado).")
    receitas = serializers.IntegerField(
        help_text="Entradas do mês: recebidas, agendadas e previstas (recorrências)."
    )
    contas_e_gastos = serializers.IntegerField(
        help_text="Saídas do mês fora do cartão: pagas, agendadas e contas previstas."
    )
    faturas = serializers.IntegerField(
        help_text="Faturas de cartão: pagas no mês (transferências) e as que ainda vencem."
    )
    atrasadas_receitas = serializers.IntegerField(
        help_text="Receitas de meses anteriores ainda não recebidas (só no mês atual)."
    )
    atrasadas_contas = serializers.IntegerField(
        help_text="Contas de meses anteriores ainda não pagas (só no mês atual)."
    )
    outros = serializers.IntegerField(
        help_text="Ignoradas e transferências entre contas que não são cartão (com sinal)."
    )
    saldo_fim = serializers.IntegerField()
    a_pagar = serializers.IntegerField(
        help_text="O que ainda vai sair até o fim do mês (agendadas, contas e faturas). "
        "Zero = tudo pago."
    )
    a_receber = serializers.IntegerField()


class ComprometidoSerializer(serializers.Serializer):
    contas_do_mes = serializers.IntegerField(help_text="Contas fixas do mês ainda não pagas.")
    atrasadas = serializers.IntegerField(
        help_text="Contas fixas de meses anteriores não pagas (só no mês atual; só a partir do "
        "mês em que a conta fixa foi cadastrada)."
    )
    gastos_futuros = serializers.IntegerField(
        help_text="Saídas agendadas (data futura) no mês, nas contas que não são cartão."
    )
    faturas = serializers.IntegerField(
        help_text="Faturas de cartão em aberto que vencem no mês + pagamentos de fatura agendados."
    )


class PosicaoSerializer(serializers.Serializer):
    """Quanto posso gastar de verdade. Mês atual: disponivel = saldo_atual -
    comprometido_total, e fim_do_mes_projetado = disponivel + a_receber + outros. Mês futuro:
    fim_do_mes_projetado = saldo_inicio - comprometido_total + a_receber + outros (sem
    disponível). Mês passado: só o realizado (comprometido e a receber zerados)."""

    mes = serializers.DateField()
    tipo = serializers.ChoiceField(choices=["passado", "atual", "futuro"])
    saldo_atual = serializers.IntegerField(
        help_text="Na conta hoje: âncora + lançamentos com data <= hoje (fuso de São Paulo) "
        "das contas ativas que não são cartão."
    )
    saldo_inicio = serializers.IntegerField(help_text="Fim do mês anterior (real ou projetado).")
    inicio_estimado_ate = serializers.DateField(
        allow_null=True,
        help_text="Se preenchido, o saldo do início foi reconstruído para trás a partir dos "
        "lançamentos, a partir do saldo informado nesta data: só está certo se tudo foi lançado.",
    )
    comprometido = ComprometidoSerializer()
    comprometido_total = serializers.IntegerField(help_text="Já reservado: o que vou pagar.")
    a_receber = serializers.IntegerField(
        help_text="Receitas previstas pendentes e entradas agendadas. Não entram no disponível."
    )
    outros = serializers.IntegerField(
        help_text="Transferências agendadas entre contas próprias (normalmente zero)."
    )
    disponivel = serializers.IntegerField(
        allow_null=True, help_text="Só no mês atual: saldo_atual - comprometido_total."
    )
    fim_do_mes_projetado = serializers.IntegerField(
        help_text="Igual a fim_do_mes.saldo_fim (real em mês passado)."
    )


class ProjecaoMesSerializer(serializers.Serializer):
    mes = serializers.DateField()
    saldo_fim = serializers.IntegerField()
    tipo = serializers.ChoiceField(choices=TIPOS_DE_MES)


class AgendadaSerializer(serializers.Serializer):
    transacao = serializers.UUIDField()
    data = serializers.DateField()
    descricao = serializers.CharField()
    valor_centavos = serializers.IntegerField()
    tipo = serializers.CharField()
    conta = serializers.UUIDField()
    ignorada = serializers.BooleanField()
    transferencia = serializers.BooleanField()
    grupo = serializers.ChoiceField(
        choices=GRUPOS, help_text="Onde entra na posição (comprometido, a receber ou outros)."
    )


class OcorrenciaPrevistaSerializer(serializers.Serializer):
    ocorrencia = serializers.UUIDField()
    nome = serializers.CharField()
    tipo = serializers.CharField()
    mes_referencia = serializers.DateField()
    vencimento = serializers.DateField()
    valor_centavos = serializers.IntegerField()
    atrasada_de_mes_anterior = serializers.BooleanField()
    grupo = serializers.ChoiceField(choices=GRUPOS)


class FaturaPrevistaSerializer(serializers.Serializer):
    conta = serializers.UUIDField()
    nome = serializers.CharField()
    fechamento = serializers.DateField()
    vencimento = serializers.DateField()
    valor_centavos = serializers.IntegerField()
    fechada = serializers.BooleanField()
    dias_configurados = serializers.BooleanField()


class FimDoMesSerializer(serializers.Serializer):
    detalhamento = DetalhamentoFimDoMesSerializer()
    posicao = PosicaoSerializer()
    agendadas = AgendadaSerializer(many=True)
    ocorrencias = OcorrenciaPrevistaSerializer(many=True)
    faturas = FaturaPrevistaSerializer(many=True)


class ResumoSerializer(serializers.Serializer):
    mes = serializers.DateField()
    saldo_atual = serializers.IntegerField()
    receitas_mes = serializers.IntegerField()
    despesas_mes = serializers.IntegerField(
        help_text="Gasto realizado: saídas até hoje - estornos + contas fixas marcadas como "
        "pagas sem transação."
    )
    despesas_previstas = serializers.IntegerField(
        help_text="Agendadas do mês + contas fixas não pagas do mês (zero em mês passado)."
    )
    comparacao_mes_anterior = ComparacaoMesAnteriorSerializer()
    contas_a_pagar = serializers.IntegerField()
    receitas_a_receber = serializers.IntegerField()
    fatura_cartao = serializers.IntegerField()
    saldo_previsto_fim_mes = serializers.IntegerField(
        help_text="Igual a fim_do_mes.saldo_fim: projetado (mês atual ou futuro) ou real."
    )
    fim_do_mes = DetalhamentoFimDoMesSerializer()
    posicao = PosicaoSerializer()
    proximos_meses = ProjecaoMesSerializer(many=True)
    gastos_por_categoria = GastoCategoriaSerializer(many=True)
    proximas_contas = ProximaContaSerializer(many=True)
    orcamentos = OrcamentoResumoSerializer(many=True)
    maiores_gastos = MaiorGastoSerializer(many=True)
    alertas = AlertaSerializer(many=True)
    ultima_sincronizacao = serializers.DateTimeField(
        allow_null=True,
        help_text="Sincronização mais antiga entre os bancos conectados (nulo se não há banco "
        "ou algum nunca sincronizou).",
    )
    conexoes_bancarias = ConexaoBancariaSerializer(many=True)


class EvolucaoMesSerializer(serializers.Serializer):
    mes = serializers.DateField()
    receitas = serializers.IntegerField()
    despesas = serializers.IntegerField()
    resultado = serializers.IntegerField()


# --- Análises ---------------------------------------------------------------------------


class RotulosAnaliseSerializer(serializers.Serializer):
    titulo = serializers.CharField(help_text="Título da comparação (mês atual e anterior).")
    atual = serializers.CharField(help_text="Rótulo curto do período (mês, intervalo ou ano).")
    anterior = serializers.CharField()


class ResumoAnaliseSerializer(serializers.Serializer):
    texto = serializers.CharField(help_text="Frase montada a partir dos números (sem IA).")
    destaque = serializers.CharField(help_text='Trecho do texto a realçar ("R$ 535 a menos").')
    sentido = serializers.ChoiceField(choices=["", "menos", "mais", "igual"])


class PontoEvolucaoSerializer(serializers.Serializer):
    mes = serializers.DateField()
    total_centavos = serializers.IntegerField()


class CategoriaAnaliseSerializer(serializers.Serializer):
    categoria = serializers.UUIDField(allow_null=True)
    nome = serializers.CharField()
    icone = serializers.CharField()
    cor = serializers.CharField()
    total_centavos = serializers.IntegerField(help_text="Gasto realizado no período.")
    anterior_centavos = serializers.IntegerField()
    diferenca_centavos = serializers.IntegerField()
    percentual = serializers.FloatField(
        allow_null=True, help_text="Variação sobre o período anterior (nulo sem gasto antes)."
    )
    evolucao = PontoEvolucaoSerializer(many=True, help_text="Os 12 meses até o fim do período.")


class OndeMaisGastoSerializer(serializers.Serializer):
    chave = serializers.CharField(help_text="Descrição normalizada (como nas regras).")
    descricao = serializers.CharField(help_text="A descrição mais comum do grupo.")
    total_centavos = serializers.IntegerField()
    vezes = serializers.IntegerField()
    categoria = serializers.UUIDField(allow_null=True)


class MaiorGastoAnaliseSerializer(serializers.Serializer):
    transacao = serializers.UUIDField()
    data = serializers.DateField()
    descricao = serializers.CharField()
    valor_centavos = serializers.IntegerField()
    categoria = serializers.UUIDField(allow_null=True)
    conta = serializers.UUIDField()


class AssinaturaSerializer(serializers.Serializer):
    chave = serializers.CharField()
    nome = serializers.CharField()
    valor_mensal_centavos = serializers.IntegerField(help_text="Mediana dos meses.")
    meses = serializers.IntegerField(help_text="Em quantos dos últimos 4 meses apareceu.")
    dia_do_mes = serializers.IntegerField(help_text="O dia mais comum (para a conta fixa).")
    categoria = serializers.UUIDField(allow_null=True)
    conta = serializers.UUIDField()


class AnalisesSerializer(serializers.Serializer):
    periodo = serializers.ChoiceField(choices=["mes", "6meses", "ano"])
    inicio = serializers.DateField()
    fim = serializers.DateField()
    anterior_inicio = serializers.DateField()
    anterior_fim = serializers.DateField()
    rotulos = RotulosAnaliseSerializer()
    resumo = ResumoAnaliseSerializer()
    total_centavos = serializers.IntegerField()
    anterior_centavos = serializers.IntegerField()
    diferenca_centavos = serializers.IntegerField()
    percentual = serializers.FloatField(allow_null=True)
    categorias = CategoriaAnaliseSerializer(many=True)
    onde_mais_gasto = OndeMaisGastoSerializer(many=True)
    maiores_gastos = MaiorGastoAnaliseSerializer(many=True)
    assinaturas = AssinaturaSerializer(many=True)
    assinaturas_total_centavos = serializers.IntegerField()
