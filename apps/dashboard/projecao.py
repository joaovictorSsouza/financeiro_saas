"""Planejamento do mês: quanto vou ter na conta no fim de um mês.

Tudo é calculado em Python a partir de 3 queries (contas, linha do tempo das transações
agregada por dia e ocorrências previstas), para o dashboard não passar de ~15 queries
mesmo com a projeção dos próximos meses.

Regras (T = hoje, F(M) = último dia do mês M):

- Saldo em X de uma conta = âncora efetiva + efeito das transações com data <= X
  (`saldos.py`). Com `data_ancora` D, a âncora efetiva é a âncora - efeito(data < D): o
  que é anterior a D já está na âncora. Só entram contas ativas que não são cartão
  ("caixa").
- Mês passado: o fim do mês é o saldo real em F(M).
- Mês atual ou futuro (projeção, acumulando os meses do meio):
      saldo de hoje
    + transações agendadas (T < data <= F(M)) nas contas de caixa, com o sinal delas
    + receitas previstas (ocorrências não recebidas de M ou antes, inclusive atrasadas)
    - contas previstas (ocorrências não pagas de M ou antes, inclusive atrasadas)
    - faturas dos cartões que vencem de hoje até F(M)
  Uma ocorrência casada com uma transação (agendada ou não) já está paga: conta uma vez só,
  pela transação.
- Fatura do cartão que vence em V e fecha em C:
      dívida do cartão em C (inclui compras agendadas até C)
    - pagamentos e estornos no cartão entre C e V (reais ou agendados)
    - o que a projeção já considerou pago nas faturas anteriores
  (nunca negativa). Faturas que venceram antes de hoje contam como pagas. Sem os dias de
  fechamento e vencimento, o mês civil: fecha e vence no último dia do mês.
"""

import datetime
from collections import defaultdict
from dataclasses import dataclass, field

from django.db.models import (
    BooleanField,
    Case,
    CharField,
    DateField,
    Exists,
    F,
    OuterRef,
    Q,
    Sum,
    Value,
    When,
)
from django.db.models.functions import TruncMonth

from apps.financas.datas import primeiro_dia, somar_meses, ultimo_dia, vencimento_no_mes
from apps.financas.models import ContaFinanceira, Ocorrencia, Recorrencia, Transacao

UM_DIA = datetime.timedelta(days=1)
# Lançamento em conta desativada nos últimos N dias vira alerta.
DIAS_LANCAMENTO_RECENTE = 30
# Mês passado: saldo real; mês atual ou futuro: projetado.
TIPOS_DE_MES = [("real", "Real"), ("projetado", "Projetado")]

# Classes das transações na linha do tempo.
NORMAL = "normal"  # entra em receitas ou em contas e gastos
PAGAMENTO_FATURA = "pagamento_fatura"  # perna de transferência com o cartão do outro lado
OUTRO = "outro"  # ignorada (sem transferência)
TRANSFERENCIA_INTERNA = "transferencia_interna"  # perna de transferência entre contas de caixa


@dataclass
class Conta:
    id: object
    nome: str
    cartao: bool
    manual: bool
    saldo_inicial: int
    saldo_banco: int
    dia_fechamento: int | None
    dia_vencimento: int | None
    data_ancora: datetime.date | None = None
    ancora: int = 0
    # (dia, tipo, classe, valor), dia ordenado
    linhas: list = field(default_factory=list)

    def saldo_em(self, data: datetime.date) -> int:
        return self.ancora + sum(_efeito(t, v) for d, t, _, v in self.linhas if d <= data)

    def entradas_entre(self, de: datetime.date, ate: datetime.date) -> int:
        """Entradas com de < data <= ate."""
        return sum(v for d, t, _, v in self.linhas if de < d <= ate and t == Transacao.Tipo.ENTRADA)


@dataclass
class Fatura:
    conta: object
    nome: str
    fechamento: datetime.date
    vencimento: datetime.date
    valor_centavos: int
    fechada: bool
    dias_configurados: bool


def classe_da_transacao(usuario):
    """NORMAL, PAGAMENTO_FATURA, TRANSFERENCIA_INTERNA ou OUTRO (ignorada), numa expressão."""
    par_no_cartao = Transacao.objects.filter(
        usuario=usuario,
        transferencia=OuterRef("transferencia"),
        conta__tipo=ContaFinanceira.Tipo.CARTAO_CREDITO,
    ).exclude(pk=OuterRef("pk"))
    return Case(
        When(
            Q(transferencia__isnull=False) & Exists(par_no_cartao),
            then=Value(PAGAMENTO_FATURA),
        ),
        When(transferencia__isnull=False, then=Value(TRANSFERENCIA_INTERNA)),
        When(ignorada=True, then=Value(OUTRO)),
        default=Value(NORMAL),
        output_field=CharField(),
    )


def grupo_da_agendada(classe: str, tipo: str) -> str:
    """Em que parte da posição uma transação agendada de conta de caixa entra."""
    if classe == TRANSFERENCIA_INTERNA:
        return "outros"  # as duas pernas estão no caixa: se anulam
    if tipo == Transacao.Tipo.ENTRADA:
        return "a_receber"
    return "faturas" if classe == PAGAMENTO_FATURA else "gastos_futuros"


def _efeito(tipo: str, valor: int) -> int:
    return valor if tipo == Transacao.Tipo.ENTRADA else -valor


def ciclo(conta: Conta, mes_vencimento: datetime.date) -> tuple[datetime.date, datetime.date]:
    """(fechamento, vencimento) da fatura que vence no mês informado."""
    if not (conta.dia_fechamento and conta.dia_vencimento):
        fim = ultimo_dia(mes_vencimento)
        return fim, fim
    vencimento = vencimento_no_mes(mes_vencimento, conta.dia_vencimento)
    mes_fechamento = (
        mes_vencimento
        if conta.dia_fechamento < conta.dia_vencimento
        else somar_meses(mes_vencimento, -1)
    )
    return vencimento_no_mes(mes_fechamento, conta.dia_fechamento), vencimento


class Planejamento:
    """Carrega os dados de um usuário uma vez e responde fim de mês, detalhamento e
    faturas para qualquer mês entre `de` e `ate`."""

    def __init__(self, usuario, hoje: datetime.date, de: datetime.date, ate: datetime.date):
        self.usuario = usuario
        self.hoje = hoje
        self.mes_atual = primeiro_dia(hoje)
        # A janela começa 2 meses antes (fechamentos de faturas e o saldo do mês anterior);
        # o que é mais antigo vira uma linha só, no dia anterior ao início.
        self.inicio = somar_meses(min(primeiro_dia(de), self.mes_atual), -2)
        self.fim = ultimo_dia(max(primeiro_dia(ate), self.mes_atual))
        self.contas = self._carregar_contas()
        self._carregar_linhas()
        self.ocorrencias = self._carregar_ocorrencias()
        self._faturas: list[Fatura] | None = None

    # --- carga (3 queries) -------------------------------------------------------------

    def _carregar_contas(self) -> dict:
        """Carrega também as desativadas, que ficam fora de tudo, só para avisar quando houver
        lançamento recente nelas (nada some em silêncio)."""
        contas = {}
        self.inativas = {}
        self.inativas_com_lancamento_recente = {}  # {conta: data do mais recente}
        for c in ContaFinanceira.objects.filter(usuario=self.usuario).values(
            "pk",
            "ativa",
            "nome",
            "tipo",
            "pluggy_account_id",
            "saldo_inicial_centavos",
            "saldo_centavos",
            "dia_fechamento",
            "dia_vencimento",
            "data_ancora",
        ):
            if not c["ativa"]:
                self.inativas[c["pk"]] = c["nome"]
                continue
            contas[c["pk"]] = Conta(
                id=c["pk"],
                nome=c["nome"],
                cartao=c["tipo"] == ContaFinanceira.Tipo.CARTAO_CREDITO,
                manual=not c["pluggy_account_id"],
                saldo_inicial=c["saldo_inicial_centavos"],
                saldo_banco=c["saldo_centavos"],
                dia_fechamento=c["dia_fechamento"],
                dia_vencimento=c["dia_vencimento"],
                data_ancora=c["data_ancora"],
            )
        return contas

    def _carregar_linhas(self) -> None:
        antes = self.inicio - UM_DIA
        linhas = (
            Transacao.objects.filter(
                usuario=self.usuario,
                transacao_pai__isnull=True,
                data__lte=self.fim,
            )
            .annotate(
                dia=Case(When(data__lt=self.inicio, then=Value(antes)), default=F("data")),
                classe=classe_da_transacao(self.usuario),
                # Anterior à âncora datada: já está nela (só tira da âncora efetiva).
                antes_da_ancora=Case(
                    When(
                        conta__data_ancora__isnull=False,
                        data__lt=F("conta__data_ancora"),
                        then=Value(True),
                    ),
                    default=Value(False),
                    output_field=BooleanField(),
                ),
            )
            .values("conta", "dia", "tipo", "classe", "antes_da_ancora")
            .annotate(total=Sum("valor_centavos"))
            .order_by("dia")
        )
        absorvido = defaultdict(int)  # efeito das transações anteriores à âncora datada
        recente = self.hoje - datetime.timedelta(days=DIAS_LANCAMENTO_RECENTE)
        for linha in linhas:
            if linha["conta"] in self.inativas:
                if recente <= linha["dia"] <= self.hoje:
                    anterior = self.inativas_com_lancamento_recente.get(linha["conta"])
                    self.inativas_com_lancamento_recente[linha["conta"]] = max(
                        linha["dia"], anterior or linha["dia"]
                    )
                continue
            conta = self.contas.get(linha["conta"])
            if conta:
                conta.linhas.append((linha["dia"], linha["tipo"], linha["classe"], linha["total"]))
                if linha["antes_da_ancora"]:
                    absorvido[conta.id] += _efeito(linha["tipo"], linha["total"])
        for conta in self.contas.values():
            if conta.manual:
                conta.ancora = conta.saldo_inicial - absorvido[conta.id]
            else:
                # Pluggy: o banco informa o saldo de hoje; a âncora sai dele.
                ate_hoje = sum(_efeito(t, v) for d, t, _, v in conta.linhas if d <= self.hoje)
                conta.ancora = conta.saldo_banco - ate_hoje

    def _carregar_ocorrencias(self) -> list[dict]:
        """Previstas (não pagas) até o fim da janela, inclusive as atrasadas de meses
        anteriores: o dinheiro ainda vai entrar ou sair. Só a partir do mês em que a
        recorrência foi cadastrada: os meses de antes são histórico (gerados ao consultar um
        mês antigo ou por um início no passado) e provavelmente já foram pagos."""
        return list(
            Ocorrencia.objects.annotate(
                mes_do_cadastro=TruncMonth("recorrencia__criado_em", output_field=DateField())
            )
            .filter(
                usuario=self.usuario,
                status=Ocorrencia.Status.PREVISTA,
                mes_referencia__lte=self.fim,
                mes_referencia__gte=F("mes_do_cadastro"),
            )
            .values(
                "pk",
                "mes_referencia",
                "vencimento",
                "valor_centavos",
                tipo=F("recorrencia__tipo"),
                nome=F("recorrencia__nome"),
                categoria=F("recorrencia__categoria"),
            )
            .order_by("vencimento", "pk")
        )

    # --- saldos ------------------------------------------------------------------------

    @property
    def caixa(self) -> list[Conta]:
        return [c for c in self.contas.values() if not c.cartao]

    def saldo_caixa_em(self, data: datetime.date) -> int:
        return sum(c.saldo_em(data) for c in self.caixa)

    @property
    def saldo_hoje(self) -> int:
        return self.saldo_caixa_em(self.hoje)

    # --- faturas -----------------------------------------------------------------------

    @property
    def faturas(self) -> list[Fatura]:
        """Faturas que vencem de hoje até o fim da janela, por cartão, na ordem."""
        if self._faturas is None:
            self._faturas = []
            for conta in self.contas.values():
                if conta.cartao:
                    self._faturas += self._faturas_do_cartao(conta)
            self._faturas.sort(key=lambda f: (f.vencimento, f.nome))
        return self._faturas

    def _faturas_do_cartao(self, conta: Conta) -> list[Fatura]:
        faturas = []
        ja_projetado = 0
        mes = somar_meses(self.mes_atual, -1)
        while mes <= primeiro_dia(self.fim):
            fechamento, vencimento = ciclo(conta, mes)
            mes = somar_meses(mes, 1)
            if vencimento < self.hoje or vencimento > self.fim:
                continue
            divida = -conta.saldo_em(fechamento)
            pagos_depois = conta.entradas_entre(fechamento, vencimento)
            valor = max(0, divida - ja_projetado - pagos_depois)
            ja_projetado += valor
            faturas.append(
                Fatura(
                    conta=conta.id,
                    nome=conta.nome,
                    fechamento=fechamento,
                    vencimento=vencimento,
                    valor_centavos=valor,
                    fechada=fechamento < self.hoje,
                    dias_configurados=bool(conta.dia_fechamento and conta.dia_vencimento),
                )
            )
        return faturas

    def faturas_entre(self, de: datetime.date, ate: datetime.date) -> list[Fatura]:
        """Faturas com de <= vencimento <= ate."""
        return [f for f in self.faturas if de <= f.vencimento <= ate]

    def proxima_fatura(self, conta_id) -> Fatura | None:
        return next((f for f in self.faturas if f.conta == conta_id), None)

    # --- meses -------------------------------------------------------------------------

    def tipo_do_mes(self, mes: datetime.date) -> str:
        return "real" if primeiro_dia(mes) < self.mes_atual else "projetado"

    def saldo_fim(self, mes: datetime.date) -> int:
        mes = primeiro_dia(mes)
        fim = ultimo_dia(mes)
        if mes < self.mes_atual:
            return self.saldo_caixa_em(fim)
        agendadas = sum(
            _efeito(t, v) for c in self.caixa for d, t, _, v in c.linhas if self.hoje < d <= fim
        )
        previstas = sum(
            o["valor_centavos"] if o["tipo"] == Recorrencia.Tipo.RECEITA else -o["valor_centavos"]
            for o in self.ocorrencias
            if o["mes_referencia"] <= mes
        )
        faturas = sum(f.valor_centavos for f in self.faturas_entre(self.hoje, fim))
        return self.saldo_hoje + agendadas + previstas - faturas

    def detalhamento(self, mes: datetime.date) -> dict:
        """Saldo no início + receitas - contas e gastos - faturas (+ atrasadas de meses
        anteriores e outros movimentos) = saldo no fim. Fecha sempre com `saldo_fim`."""
        mes = primeiro_dia(mes)
        fim = ultimo_dia(mes)
        projetado = mes >= self.mes_atual
        linhas = defaultdict(int)
        a_pagar = a_receber = 0
        for conta in self.caixa:
            for d, t, classe, v in conta.linhas:
                if not mes <= d <= fim:
                    continue
                futura = d > self.hoje
                if classe == NORMAL and t == Transacao.Tipo.ENTRADA:
                    linhas["receitas"] += v
                    a_receber += v if futura else 0
                elif classe == NORMAL:
                    linhas["contas_e_gastos"] += v
                    a_pagar += v if futura else 0
                elif classe == PAGAMENTO_FATURA and t == Transacao.Tipo.SAIDA:
                    linhas["faturas"] += v
                    a_pagar += v if futura else 0
                else:
                    linhas["outros"] += _efeito(t, v)
        if projetado:
            for o in self.ocorrencias:
                receita = o["tipo"] == Recorrencia.Tipo.RECEITA
                if o["mes_referencia"] == mes:
                    linhas["receitas" if receita else "contas_e_gastos"] += o["valor_centavos"]
                elif o["mes_referencia"] < mes == self.mes_atual:
                    chave = "atrasadas_receitas" if receita else "atrasadas_contas"
                    linhas[chave] += o["valor_centavos"]
                else:
                    continue
                if receita:
                    a_receber += o["valor_centavos"]
                else:
                    a_pagar += o["valor_centavos"]
            for f in self.faturas_entre(max(mes, self.hoje), fim):
                linhas["faturas"] += f.valor_centavos
                a_pagar += f.valor_centavos

        inicio = self.saldo_fim(somar_meses(mes, -1))
        saldo_fim = self.saldo_fim(mes)
        return {
            "mes": mes,
            "tipo": "projetado" if projetado else "real",
            "saldo_inicio": inicio,
            "receitas": linhas["receitas"],
            "contas_e_gastos": linhas["contas_e_gastos"],
            "faturas": linhas["faturas"],
            "atrasadas_receitas": linhas["atrasadas_receitas"],
            "atrasadas_contas": linhas["atrasadas_contas"],
            "outros": linhas["outros"],
            "saldo_fim": saldo_fim,
            "a_pagar": a_pagar if projetado else 0,
            "a_receber": a_receber if projetado else 0,
        }

    def inicio_estimado(self, mes: datetime.date) -> datetime.date | None:
        """A data do ajuste de saldo mais recente que é posterior ao início do mês, se houver:
        o saldo do início foi reconstruído para trás a partir dos lançamentos e só está certo
        se tudo entre o início do mês e o ajuste foi lançado."""
        datas = [
            c.data_ancora
            for c in self.caixa
            if c.manual and c.data_ancora and c.data_ancora > primeiro_dia(mes)
        ]
        return max(datas) if datas else None

    def tipo_da_posicao(self, mes: datetime.date) -> str:
        if mes < self.mes_atual:
            return "passado"
        return "atual" if mes == self.mes_atual else "futuro"

    def posicao(self, mes: datetime.date) -> dict:
        """Quanto posso gastar de verdade (definições no CLAUDE.md, "Disponível").

        Mês atual:
            disponível = saldo atual - comprometido
            fim do mês projetado = disponível + a receber + outros
        Mês futuro (encadeado): a base é o fim projetado do mês anterior, e não há
        "disponível". Mês passado: só o realizado (sem comprometido nem a receber).

        Comprometido: contas fixas pendentes do mês, atrasadas de meses anteriores (só no mês
        atual), gastos agendados no mês e faturas que vencem no mês (com os pagamentos de
        fatura agendados). A receber: receitas previstas (com as atrasadas, no mês atual) e
        entradas agendadas. Outros: transferências agendadas entre contas de caixa (somam 0
        quando as duas contas estão ativas). Fecha sempre com `saldo_fim` (há teste)."""
        mes = primeiro_dia(mes)
        fim = ultimo_dia(mes)
        comprometido = {"contas_do_mes": 0, "atrasadas": 0, "gastos_futuros": 0, "faturas": 0}
        resultado = {
            "mes": mes,
            "tipo": self.tipo_da_posicao(mes),
            "saldo_atual": self.saldo_hoje,
            "saldo_inicio": self.saldo_fim(somar_meses(mes, -1)),
            "inicio_estimado_ate": self.inicio_estimado(mes),
            "comprometido": comprometido,
            "comprometido_total": 0,
            "a_receber": 0,
            "outros": 0,
            "disponivel": None,
            "fim_do_mes_projetado": self.saldo_fim(mes),
        }
        if mes < self.mes_atual:
            return resultado

        atual = mes == self.mes_atual
        desde = self.hoje if atual else mes - UM_DIA  # transações com desde < data <= fim
        a_receber = 0
        for conta in self.caixa:
            for d, t, classe, v in conta.linhas:
                if not desde < d <= fim:
                    continue
                grupo = grupo_da_agendada(classe, t)
                if grupo == "outros":
                    continue  # entra no resíduo abaixo
                if grupo == "a_receber":
                    a_receber += v
                else:
                    comprometido[grupo] += v
        for o in self.ocorrencias:
            if o["mes_referencia"] == mes:
                atrasada = False
            elif atual and o["mes_referencia"] < mes:
                atrasada = True
            else:
                continue
            if o["tipo"] == Recorrencia.Tipo.RECEITA:
                a_receber += o["valor_centavos"]
            else:
                comprometido["atrasadas" if atrasada else "contas_do_mes"] += o["valor_centavos"]
        comprometido["faturas"] += sum(
            f.valor_centavos for f in self.faturas_entre(max(mes, self.hoje), fim)
        )
        total = sum(comprometido.values())
        base = self.saldo_hoje if atual else resultado["saldo_inicio"]
        resultado.update(
            comprometido_total=total,
            a_receber=a_receber,
            # As transferências agendadas entre contas de caixa (0 com as duas contas ativas).
            # Calculado como resíduo, para a soma fechar sempre.
            outros=resultado["fim_do_mes_projetado"] - (base - total + a_receber),
            disponivel=self.saldo_hoje - total if atual else None,
        )
        return resultado

    def proximos_meses(self, mes: datetime.date, quantidade: int = 3) -> list[dict]:
        resultado = []
        for i in range(1, quantidade + 1):
            alvo = somar_meses(primeiro_dia(mes), i)
            resultado.append(
                {"mes": alvo, "saldo_fim": self.saldo_fim(alvo), "tipo": self.tipo_do_mes(alvo)}
            )
        return resultado

    # --- itens (o que entrou no cálculo) -----------------------------------------------

    def ocorrencias_do_detalhamento(self, mes: datetime.date) -> list[dict]:
        mes = primeiro_dia(mes)
        if mes < self.mes_atual:
            return []
        return [
            {**o, "atrasada_de_mes_anterior": o["mes_referencia"] < mes}
            for o in self.ocorrencias
            if o["mes_referencia"] == mes or (o["mes_referencia"] < mes == self.mes_atual)
        ]

    def soma_conferida(self, mes: datetime.date) -> bool:
        """O detalhamento fecha com o saldo do fim (usado nos testes)."""
        d = self.detalhamento(mes)
        conta = (
            d["saldo_inicio"]
            + d["receitas"]
            - d["contas_e_gastos"]
            - d["faturas"]
            + d["atrasadas_receitas"]
            - d["atrasadas_contas"]
            + d["outros"]
        )
        return conta == d["saldo_fim"]


def janela_para(mes: datetime.date, hoje: datetime.date, meses_seguintes: int = 3):
    """(de, ate) para responder o mês, o anterior (saldo no início) e os seguintes."""
    mes = primeiro_dia(mes)
    return somar_meses(mes, -1), ultimo_dia(
        somar_meses(max(mes, primeiro_dia(hoje)), meses_seguintes)
    )
