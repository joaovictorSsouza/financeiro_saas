import type { Page, Request } from '@playwright/test';

/**
 * API falsa com estado, interceptada pelo Playwright: o que o app grava aparece nas leituras
 * seguintes. Rotas não previstas respondem 404 e ficam em `desconhecidas` (o teste confere).
 */

type Json = Record<string, unknown>;

const BASE = { criado_em: '2026-11-01T10:00:00-03:00', atualizado_em: '2026-11-01T10:00:00-03:00' };
export const HOJE = '2026-11-27';

function categoria(id: string, nome: string, tipo: 'gasto' | 'receita', pai: string | null = null) {
  return { ...BASE, id, nome, tipo, icone: '', cor: '#000000', categoria_pai: pai, ativa: true };
}

function conta(dados: Json) {
  return {
    ...BASE,
    tipo: 'corrente',
    instituicao: '',
    saldo_centavos: 0,
    data_ancora: null,
    limite_centavos: null,
    dia_fechamento: null,
    dia_vencimento: null,
    ativa: true,
    manual: true,
    conexao_pluggy: null,
    pluggy_account_id: '',
    ...dados,
  };
}

function transacao(dados: Json) {
  return {
    ...BASE,
    descricao_original: '',
    categoria: null,
    categoria_definida_manualmente: false,
    origem: 'manual',
    pluggy_transaction_id: '',
    status: 'postada',
    removida_na_origem_em: null,
    parcela_atual: null,
    total_parcelas: null,
    ignorada: false,
    ignorada_definida_manualmente: false,
    observacao: '',
    estorno: false,
    transacao_pai: null,
    dividida: false,
    partes: [],
    sugestao_regra: null,
    agendada: false,
    transferencia: null,
    transferencia_conta: null,
    ...dados,
  };
}

function pagina(results: unknown[]) {
  return { count: results.length, next: null, previous: null, results };
}

/** Textos e valores longos (o teste de layout confere que nada estoura a largura da tela). */
export const DESCRICAO_LONGA =
  'Pix para JOSEDASILVASAUROFERREIRADOSSANTOS OLIVEIRA PEREIRA LTDA ME ref nov/2026';
export const VALOR_LONGO = 123456789; // R$ 1.234.567,89

/** Efeito de uma transação no saldo da conta (como o backend: as ignoradas contam, as
 * agendadas só no dia). */
function efeito(t: Json): number {
  if (String(t.data) > HOJE || t.transacao_pai) return 0;
  const valor = Number(t.valor_centavos);
  return t.tipo === 'entrada' ? valor : -valor;
}

/** Saldo de hoje: a âncora (`saldo_centavos` guardado) + as transações até hoje. Com
 * `data_ancora`, as de data anterior já estão na âncora (como o backend). */
function saldoDaConta(estado: Estado, c: Json): number {
  const ancora = typeof c.data_ancora === 'string' ? c.data_ancora : '';
  return (
    Number(c.saldo_centavos) +
    estado.transacoes
      .filter((t) => t.conta === c.id && String(t.data) >= ancora)
      .reduce((soma, t) => soma + efeito(t), 0)
  );
}

const ehCaixa = (estado: Estado, contaId: unknown) =>
  estado.contas.some((c) => c.id === contaId && c.ativa && c.tipo !== 'cartao_credito');

/** Em que parte da posição entra uma transação agendada de conta de caixa. */
function grupoDaAgendada(estado: Estado, t: Json): string {
  if (t.transferencia) return ehCaixa(estado, t.transferencia_conta) ? 'outros' : 'faturas';
  return t.tipo === 'entrada' ? 'a_receber' : 'gastos_futuros';
}

/** Agendadas do mês nas contas de caixa (como o backend: data > hoje). */
function agendadasDoMes(estado: Estado, mes: string): Json[] {
  return estado.transacoes.filter(
    (t) =>
      String(t.data) > HOJE &&
      String(t.data).startsWith(mes.slice(0, 7)) &&
      ehCaixa(estado, t.conta),
  );
}

/** Contas e receitas fixas ainda não pagas do mês. */
function pendentesDoMes(estado: Estado, mes: string): Json[] {
  return estado.ocorrencias.filter((o) => o.mes_referencia === mes && o.status !== 'paga');
}

/** A posição do mês ("quanto posso gastar de verdade"), calculada pelo estado como o backend:
 * disponível = saldo atual − comprometido; fim = disponível + a receber. Sem faturas nos
 * dados fixos (a do cartão venceu antes de hoje). */
function posicaoDoMes(estado: Estado, mes: string): Json {
  const caixa = estado.contas.filter((c) => c.ativa && c.tipo !== 'cartao_credito');
  const saldoAtual = caixa.reduce((soma, c) => soma + saldoDaConta(estado, c), 0);
  const comprometido = { contas_do_mes: 0, atrasadas: 0, gastos_futuros: 0, faturas: 0 };
  let aReceber = 0;
  let outros = 0;
  for (const t of agendadasDoMes(estado, mes)) {
    const grupo = grupoDaAgendada(estado, t);
    const valor = Number(t.valor_centavos);
    if (grupo === 'outros') outros += t.tipo === 'entrada' ? valor : -valor;
    else if (grupo === 'a_receber') aReceber += valor;
    else comprometido[grupo as keyof typeof comprometido] += valor;
  }
  for (const o of pendentesDoMes(estado, mes)) {
    if (o.tipo === 'receita') aReceber += Number(o.valor_centavos);
    else comprometido.contas_do_mes += Number(o.valor_centavos);
  }
  const total = Object.values(comprometido).reduce((a, b) => a + b, 0);
  const mesAtual = `${HOJE.slice(0, 7)}-01`;
  const tipo = mes === mesAtual ? 'atual' : mes < mesAtual ? 'passado' : 'futuro';
  const disponivel = saldoAtual - total;
  return {
    mes,
    tipo,
    saldo_atual: saldoAtual,
    saldo_inicio: 401035,
    inicio_estimado_ate: null,
    comprometido,
    comprometido_total: total,
    a_receber: aReceber,
    outros,
    disponivel: tipo === 'atual' ? disponivel : null,
    fim_do_mes_projetado: disponivel + aReceber + outros,
  };
}

/** A posição com valores longos (layout). */
const POSICAO_LONGA = {
  tipo: 'atual',
  saldo_atual: VALOR_LONGO,
  saldo_inicio: VALOR_LONGO,
  inicio_estimado_ate: '2026-11-20',
  comprometido: {
    contas_do_mes: VALOR_LONGO,
    atrasadas: VALOR_LONGO,
    gastos_futuros: VALOR_LONGO,
    faturas: VALOR_LONGO,
  },
  comprometido_total: 4 * VALOR_LONGO,
  a_receber: VALOR_LONGO,
  outros: -VALOR_LONGO,
  disponivel: -3 * VALOR_LONGO,
  fim_do_mes_projetado: -3 * VALOR_LONGO,
};

/** O que muda no resumo com o que o app gravou: saldo de hoje, gastos do mês por categoria
 * (raiz) e o fim do mês. A base é a mesma dos dados fixos. */
function resumoComTransacoes(estado: Estado, mes: string): Json {
  const base = resumo(mes, false);
  const doMes = estado.transacoes.filter(
    (t) => String(t.data).startsWith(mes.slice(0, 7)) && !t.ignorada && !t.dividida,
  );
  const gastos = doMes.filter((t) => t.tipo === 'saida' && String(t.data) <= HOJE);
  const porCategoria = new Map<string | null, number>();
  for (const t of gastos) {
    const cat = estado.categorias.find((c) => c.id === t.categoria);
    const raiz = cat ? String(cat.categoria_pai ?? cat.id) : null;
    porCategoria.set(raiz, (porCategoria.get(raiz) ?? 0) + Number(t.valor_centavos));
  }
  const totalGastos = [...porCategoria.values()].reduce((a, b) => a + b, 0);
  const caixa = estado.contas.filter((c) => c.ativa && c.tipo !== 'cartao_credito');
  const saldoAtual = caixa.reduce((soma, c) => soma + saldoDaConta(estado, c), 0);
  const variacao = saldoAtual - 482035;
  const fim = base.fim_do_mes as Json;
  return {
    ...base,
    posicao: posicaoDoMes(estado, mes),
    saldo_atual: saldoAtual,
    despesas_mes: Number(base.despesas_mes) + totalGastos,
    saldo_previsto_fim_mes: Number(base.saldo_previsto_fim_mes) + variacao,
    fim_do_mes: { ...fim, saldo_fim: Number(fim.saldo_fim) + variacao },
    gastos_por_categoria: [...porCategoria.entries()].map(([id, total]) => {
      const cat = estado.categorias.find((c) => c.id === id);
      return {
        categoria: id,
        nome: cat ? cat.nome : 'Sem categoria',
        icone: '',
        cor: '#000000',
        realizado_centavos: total,
        previsto_centavos: 0,
        total_centavos: total,
        percentual: PERCENTUAL(total, totalGastos),
      };
    }),
  };
}

function resumo(mes: string, longos: boolean): Json {
  const detalhamento = {
    mes,
    tipo: 'projetado',
    saldo_inicio: 401035,
    receitas: 250000,
    contas_e_gastos: 215300,
    faturas: 145000,
    atrasadas_receitas: 0,
    atrasadas_contas: 0,
    outros: 0,
    saldo_fim: 290735,
    a_pagar: 175000,
    a_receber: 0,
  };
  if (longos) {
    Object.assign(detalhamento, {
      saldo_inicio: VALOR_LONGO,
      receitas: VALOR_LONGO,
      contas_e_gastos: -VALOR_LONGO,
      faturas: VALOR_LONGO,
      atrasadas_receitas: VALOR_LONGO,
      atrasadas_contas: VALOR_LONGO,
      outros: -VALOR_LONGO,
      saldo_fim: -VALOR_LONGO,
      a_pagar: VALOR_LONGO,
    });
    const meses = ['2026-12-01', '2027-01-01', '2027-02-01'];
    return {
      ...resumo(mes, false),
      saldo_atual: VALOR_LONGO,
      receitas_mes: VALOR_LONGO,
      despesas_mes: VALOR_LONGO,
      despesas_previstas: VALOR_LONGO,
      comparacao_mes_anterior: {
        receitas: { anterior: 100, diferenca: VALOR_LONGO, percentual: 123456.7 },
        despesas: { anterior: 100, diferenca: -VALOR_LONGO, percentual: -99.9 },
      },
      fatura_cartao: VALOR_LONGO,
      saldo_previsto_fim_mes: -VALOR_LONGO,
      fim_do_mes: detalhamento,
      posicao: { ...POSICAO_LONGA, mes },
      proximos_meses: meses.map((m) => ({ mes: m, saldo_fim: -VALOR_LONGO, tipo: 'projetado' })),
      gastos_por_categoria: ['cat-ali', 'cat-tra', 'cat-mor', 'cat-longa', 'cat-out', null].map(
        (id, i) => ({
          categoria: id,
          nome: id === 'cat-longa' ? DESCRICAO_LONGA : `Categoria ${String(i)}`,
          icone: '',
          cor: '#000000',
          realizado_centavos: VALOR_LONGO - i,
          previsto_centavos: VALOR_LONGO,
          total_centavos: 2 * VALOR_LONGO - i,
          percentual: 16.6,
        }),
      ),
      proximas_contas: [1, 2, 3].map((i) => ({
        ocorrencia: `oc-p${String(i)}`,
        nome: DESCRICAO_LONGA,
        vencimento: `2026-11-2${String(7 + (i % 3))}`,
        valor_centavos: VALOR_LONGO,
        categoria: 'cat-mor',
      })),
      orcamentos: [
        {
          orcamento: 'orc-1',
          categoria: 'cat-longa',
          nome: DESCRICAO_LONGA,
          gasto_centavos: 50,
          previsto_centavos: VALOR_LONGO,
          limite_centavos: 100,
          restante_centavos: 50,
          percentual: 50,
          percentual_com_previsto: 123456789,
          pode_estourar: true,
        },
      ],
      maiores_gastos: [1, 2, 3].map((i) => ({
        transacao: `t-longa-${String(i)}`,
        data: HOJE,
        descricao: DESCRICAO_LONGA,
        valor_centavos: VALOR_LONGO,
        categoria: 'cat-longa',
        categoria_nome: DESCRICAO_LONGA,
        conta: 'conta-cc',
      })),
      alertas: [
        { tipo: 'fatura_nao_ignorada', mensagem: DESCRICAO_LONGA, transacao: null },
        {
          tipo: 'lancamento_em_conta_inativa',
          mensagem: DESCRICAO_LONGA,
          transacao: null,
          conta: 'conta-cc',
        },
      ],
    };
  }
  return {
    mes,
    saldo_atual: 482035,
    receitas_mes: 850000,
    despesas_mes: 621500,
    despesas_previstas: 0,
    comparacao_mes_anterior: {
      receitas: { anterior: 850000, diferenca: 0, percentual: 0 },
      despesas: { anterior: 675000, diferenca: -53500, percentual: -7.9 },
    },
    contas_a_pagar: 30000,
    receitas_a_receber: 0,
    fatura_cartao: 145000,
    saldo_previsto_fim_mes: 290735,
    fim_do_mes: detalhamento,
    proximos_meses: [],
    gastos_por_categoria: [],
    proximas_contas: [],
    orcamentos: [],
    maiores_gastos: [],
    alertas: [],
    ultima_sincronizacao: null,
    conexoes_bancarias: [],
  };
}

/** Análises: dados fixos (o cálculo é do backend), menos as assinaturas, que somem quando
 * viram conta fixa. Com `longos`, textos e valores longos e muitas linhas. */
function analises(estado: Estado, periodo: string, ate: string, longos: boolean): Json {
  const nome = (curto: string) => (longos ? DESCRICAO_LONGA : curto);
  const valor = (normal: number) => (longos ? VALOR_LONGO : normal);
  const meses = Array.from({ length: 12 }, (_, i) => {
    const total = 2026 * 12 + 10 - (11 - i); // novembro de 2026 = índice 11
    const ano = Math.floor(total / 12);
    const mes = String((total % 12) + 1).padStart(2, '0');
    return `${String(ano)}-${mes}-01`;
  });
  const categoria = (id: string, curto: string, total: number, pct: number | null) => ({
    categoria: id,
    nome: nome(curto),
    icone: '',
    cor: '#000000',
    total_centavos: valor(total),
    anterior_centavos: valor(total),
    diferenca_centavos: 0,
    percentual: longos ? -99.9 : pct,
    evolucao: meses.map((mes, i) => ({ mes, total_centavos: valor(total - i * 1000) })),
  });
  const fixas = new Set(estado.recorrencias.map((r) => normalizar(r.nome)));
  const assinaturas = [
    // Com `longos`, o nome não pode ser igual ao das contas fixas longas (sairia da lista).
    {
      chave: 'netflix com',
      nome: longos ? `NETFLIX ${DESCRICAO_LONGA}` : 'NETFLIX.COM',
      valor: 5590,
      dia: 12,
    },
    {
      chave: 'spotify',
      nome: longos ? `Spotify ${DESCRICAO_LONGA}` : 'Spotify',
      valor: 2190,
      dia: 3,
    },
  ]
    .filter((a) => !fixas.has(normalizar(a.nome)))
    .map((a) => ({
      chave: a.chave,
      nome: a.nome,
      valor_mensal_centavos: valor(a.valor),
      meses: 4,
      dia_do_mes: a.dia,
      categoria: 'cat-mor',
      conta: 'conta-cc',
    }));
  const repetir = <T>(item: (i: number) => T) =>
    Array.from({ length: longos ? 8 : 1 }, (_, i) => item(i));
  return {
    periodo,
    inicio: `${ate}-01`,
    fim: `${ate}-30`,
    anterior_inicio: '2026-10-01',
    anterior_fim: '2026-10-31',
    rotulos: {
      titulo: periodo === 'ano' ? '2026 × 2025 (jan–nov)' : 'Novembro × outubro',
      atual: 'nov',
      anterior: 'out',
    },
    resumo: {
      texto: `Você gastou R$ 535 a menos que em outubro, principalmente em ${nome('Alimentação')}.`,
      destaque: 'R$ 535 a menos',
      sentido: 'menos',
    },
    total_centavos: valor(430000),
    anterior_centavos: valor(483500),
    diferenca_centavos: -53500,
    percentual: -11.1,
    categorias: [
      categoria('cat-mor', 'Moradia', 210000, 0),
      categoria('cat-ali', 'Alimentação', 148000, -22.1),
      categoria('cat-tra', 'Transporte', 82000, 9.3),
      ...repetir((i) => categoria(`cat-longa-${String(i)}`, 'Longa', 1000, null)),
    ],
    onde_mais_gasto: repetir((i) => ({
      chave: `uber trip ${String(i)}`,
      descricao: nome('UBER *TRIP'),
      total_centavos: valor(42000),
      vezes: 14,
      categoria: 'cat-tra',
    })),
    maiores_gastos: repetir((i) => ({
      transacao: `t-maior-${String(i)}`,
      data: '2026-11-05',
      descricao: nome('Aluguel'),
      valor_centavos: valor(210000),
      categoria: 'cat-mor',
      conta: 'conta-cc',
    })),
    assinaturas,
    assinaturas_total_centavos: assinaturas.reduce((soma, a) => soma + a.valor_mensal_centavos, 0),
  };
}

type Estado = {
  contas: Json[];
  categorias: Json[];
  recorrencias: Json[];
  ocorrencias: Json[];
  transacoes: Json[];
  regras: Json[];
  orcamentos: Json[];
};

/** Sem acentos e sem caixa, como `services/texto.normalizar` do backend. */
function normalizar(texto: unknown): string {
  return (typeof texto === 'string' ? texto : '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const PERCENTUAL = (parte: number, total: number) => Math.round((parte * 1000) / total) / 10;

function faixa(pct: number) {
  return pct >= 100 ? 'estourado' : pct >= 80 ? 'alerta' : 'normal';
}

/** Gasto realizado (até hoje) e previsto (agendado) de um orçamento: categoria + filhas. */
function gastosDoOrcamento(estado: Estado, orc: Json) {
  const ids = new Set([
    orc.categoria,
    ...estado.categorias.filter((c) => c.categoria_pai === orc.categoria).map((c) => c.id),
  ]);
  const mes = String(orc.mes_referencia).slice(0, 7);
  let gasto = 0;
  let previsto = 0;
  for (const t of estado.transacoes) {
    if (t.tipo !== 'saida' || t.ignorada || !ids.has(t.categoria)) continue;
    if (!String(t.data).startsWith(mes)) continue;
    if (String(t.data) > HOJE) previsto += Number(t.valor_centavos);
    else gasto += Number(t.valor_centavos);
  }
  return { gasto, previsto };
}

function progresso(estado: Estado, orc: Json): Json {
  const limite = Number(orc.limite_centavos);
  const { gasto, previsto } = gastosDoOrcamento(estado, orc);
  const nome = estado.categorias.find((c) => c.id === orc.categoria)?.nome ?? '';
  const pct = PERCENTUAL(gasto, limite);
  return {
    orcamento: orc.id,
    categoria: orc.categoria,
    nome,
    gasto_centavos: gasto,
    previsto_centavos: previsto,
    limite_centavos: limite,
    restante_centavos: limite - gasto,
    percentual: pct,
    percentual_com_previsto: PERCENTUAL(gasto + previsto, limite),
    pode_estourar: gasto + previsto > limite,
    faixa: faixa(pct),
  };
}

function regraCasa(regra: Json, t: Json): boolean {
  const valor = normalizar(regra.valor);
  const texto = normalizar(t.descricao);
  if (regra.operador === 'comeca_com') return texto.startsWith(valor);
  if (regra.operador === 'igual') return texto === valor;
  return texto.includes(valor);
}

/** Resposta que não é JSON (o CSV da exportação). */
type Arquivo = { arquivo: { nome: string; conteudo: string } };

/** Muitas linhas (para rolar) com textos e valores longos. */
function semearDadosLongos(estado: Estado) {
  estado.categorias.push(categoria('cat-longa', DESCRICAO_LONGA, 'gasto'));
  for (let i = 1; i <= 10; i++) {
    estado.categorias.push(
      categoria(`cat-sub-${String(i)}`, `${DESCRICAO_LONGA} ${String(i)}`, 'gasto', 'cat-longa'),
    );
    estado.regras.push({
      ...BASE,
      id: `regra-longa-${String(i)}`,
      campo: 'descricao',
      operador: 'contem',
      valor: DESCRICAO_LONGA,
      categoria: 'cat-longa',
      prioridade: 20 - i,
    });
    estado.orcamentos.push({
      ...BASE,
      id: `orc-longo-${String(i)}`,
      categoria: i === 1 ? 'cat-longa' : `cat-sub-${String(i)}`,
      mes_referencia: '2026-11-01',
      limite_centavos: 100 * i,
    });
  }
  for (let i = 1; i <= 8; i++) {
    estado.contas.push(
      conta({
        id: `conta-extra-${String(i)}`,
        nome: DESCRICAO_LONGA,
        saldo_centavos: -VALOR_LONGO,
      }),
    );
  }
  estado.contas.push(
    conta({ id: 'conta-longa', nome: DESCRICAO_LONGA, saldo_centavos: VALOR_LONGO }),
    conta({
      id: 'conta-cartao-longo',
      nome: DESCRICAO_LONGA,
      tipo: 'cartao_credito',
      saldo_centavos: -VALOR_LONGO,
      limite_centavos: VALOR_LONGO * 2,
      dia_fechamento: 5,
      dia_vencimento: 15,
    }),
  );
  for (let i = 1; i <= 30; i++) {
    const dia = String(1 + (i % 27)).padStart(2, '0');
    estado.transacoes.push(
      transacao({
        id: `t-longa-${String(i)}`,
        conta: i % 2 ? 'conta-longa' : 'conta-cc',
        tipo: i % 3 ? 'saida' : 'entrada',
        valor_centavos: VALOR_LONGO,
        data: `2026-11-${dia}`,
        descricao: DESCRICAO_LONGA,
        categoria: i % 5 ? (i % 3 ? 'cat-longa' : 'cat-sal') : null,
      }),
    );
  }
  for (let i = 1; i <= 12; i++) {
    const tipo = i % 4 ? 'conta' : 'receita';
    const dia = String(1 + ((i * 2) % 28)).padStart(2, '0');
    const rec = {
      ...BASE,
      id: `rec-longa-${String(i)}`,
      tipo,
      nome: DESCRICAO_LONGA,
      valor_previsto_centavos: VALOR_LONGO,
      dia_do_mes: Number(dia),
      categoria: tipo === 'conta' ? 'cat-longa' : 'cat-sal',
      conta_padrao: 'conta-longa',
      inicio: '2026-01-01',
      fim: null,
      total_parcelas: null,
      ativa: true,
    };
    estado.recorrencias.push(rec);
    const vencimento = `2026-11-${dia}`;
    estado.ocorrencias.push({
      ...BASE,
      id: `oc-longa-${String(i)}`,
      recorrencia: rec.id,
      nome: DESCRICAO_LONGA,
      tipo,
      categoria: rec.categoria,
      mes_referencia: '2026-11-01',
      vencimento,
      valor_centavos: VALOR_LONGO,
      status: i % 3 === 0 ? 'paga' : vencimento < HOJE ? 'atrasada' : 'prevista',
      transacao: i % 3 === 0 ? 't-longa-1' : null,
      paga_em: i % 3 === 0 ? vencimento : null,
      casamento_automatico: true,
    });
  }
}

export type Chamada = { metodo: string; caminho: string; corpo: Json | undefined };

export async function instalarApiFalsa(page: Page, { longos = false } = {}) {
  let sequencia = 0;
  const novoId = (prefixo: string) => `${prefixo}-${String(++sequencia)}`;

  const estado: Estado = {
    contas: [
      conta({ id: 'conta-cc', nome: 'Itaú', saldo_centavos: 482035 }),
      conta({
        id: 'conta-cartao',
        nome: 'Nubank',
        tipo: 'cartao_credito',
        saldo_centavos: -145000,
        limite_centavos: 600000,
        dia_fechamento: 5,
        dia_vencimento: 15,
      }),
    ],
    categorias: [
      categoria('cat-ali', 'Alimentação', 'gasto'),
      categoria('cat-mer', 'Mercado', 'gasto', 'cat-ali'),
      categoria('cat-tra', 'Transporte', 'gasto'),
      categoria('cat-mor', 'Moradia', 'gasto'),
      categoria('cat-sal', 'Salário', 'receita'),
      categoria('cat-out', 'Outras receitas', 'receita'),
    ],
    recorrencias: [],
    ocorrencias: [],
    transacoes: [],
    regras: [],
    orcamentos: [],
  };
  if (longos) semearDadosLongos(estado);
  const chamadas: Chamada[] = [];
  const desconhecidas: string[] = [];
  /** "MÉTODO /caminho/" → atraso (ms) das próximas `vezes` respostas. */
  const atrasos = new Map<string, { ms: number; vezes: number }>();

  const atualizar = (lista: Json[], id: string | undefined, corpo: Json = {}) => {
    const item = lista.find((x) => x.id === id);
    if (item) Object.assign(item, corpo);
    return item;
  };
  const remover = (lista: Json[], id: string | undefined) => {
    const i = lista.findIndex((x) => x.id === id);
    if (i >= 0) lista.splice(i, 1);
  };

  const rotas: Record<string, (corpo: Json | undefined, params: string[], url: URL) => unknown> = {
    'POST /api/v1/auth/refresh/': () => ({ access: 'access-e2e', refresh: 'refresh-e2e' }),
    'GET /api/v1/me/': () => ({ id: 'u1', email: 'eu@exemplo.com', nome: 'Ana Souza' }),
    'GET /api/v1/contas/': () =>
      pagina(
        longos
          ? estado.contas
          : estado.contas.map((c) => ({ ...c, saldo_centavos: saldoDaConta(estado, c) })),
      ),
    'GET /api/v1/categorias/': () => pagina(estado.categorias),
    'GET /api/v1/recorrencias/': () => pagina(estado.recorrencias),
    'GET /api/v1/ocorrencias/': () => pagina(estado.ocorrencias),
    'GET /api/v1/transacoes/': () => pagina(estado.transacoes),
    'GET /api/v1/dashboard/resumo/': (_c, _p, url) => {
      const mes = `${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`;
      return longos ? resumo(mes, true) : resumoComTransacoes(estado, mes);
    },
    'GET /api/v1/dashboard/fim-do-mes/': (_c, _p, url) => {
      const mes = `${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`;
      if (!longos) {
        return {
          detalhamento: resumo(mes, false).fim_do_mes,
          posicao: posicaoDoMes(estado, mes),
          agendadas: agendadasDoMes(estado, mes).map((t) => ({
            transacao: t.id,
            data: t.data,
            descricao: t.descricao,
            valor_centavos: t.valor_centavos,
            tipo: t.tipo,
            conta: t.conta,
            ignorada: t.ignorada,
            transferencia: Boolean(t.transferencia),
            grupo: grupoDaAgendada(estado, t),
          })),
          ocorrencias: pendentesDoMes(estado, mes).map((o) => ({
            ocorrencia: o.id,
            nome: o.nome,
            tipo: o.tipo,
            mes_referencia: o.mes_referencia,
            vencimento: o.vencimento,
            valor_centavos: o.valor_centavos,
            atrasada_de_mes_anterior: false,
            grupo: o.tipo === 'receita' ? 'a_receber' : 'contas_do_mes',
          })),
          faturas: [],
        };
      }
      const nome = DESCRICAO_LONGA;
      const valor = VALOR_LONGO;
      return {
        detalhamento: resumo(mes, true).fim_do_mes,
        posicao: { ...POSICAO_LONGA, mes },
        agendadas: [
          {
            transacao: 't-ag',
            data: '2026-11-29',
            descricao: nome,
            valor_centavos: valor,
            tipo: 'saida',
            conta: 'conta-longa',
            ignorada: false,
            transferencia: false,
            grupo: 'gastos_futuros',
          },
        ],
        ocorrencias: [
          {
            ocorrencia: 'oc-prev',
            nome,
            tipo: 'conta',
            mes_referencia: '2026-10-01',
            vencimento: '2026-10-30',
            valor_centavos: valor,
            atrasada_de_mes_anterior: true,
            grupo: 'atrasadas',
          },
        ],
        faturas: [
          {
            conta: 'conta-cartao',
            nome,
            fechamento: '2026-11-05',
            vencimento: '2026-11-15',
            valor_centavos: valor,
            fechada: true,
            dias_configurados: true,
          },
        ],
      };
    },
    'GET /api/v1/dashboard/analises/': (_c, _p, url) =>
      analises(
        estado,
        url.searchParams.get('periodo') ?? 'mes',
        url.searchParams.get('ate') ?? HOJE.slice(0, 7),
        longos,
      ),
    'GET /api/v1/dashboard/evolucao/': () =>
      ['06', '07', '08', '09', '10', '11'].map((m) => ({
        mes: `2026-${m}-01`,
        receitas: 850000,
        despesas: 600000,
        resultado: 250000,
      })),
    'POST /api/v1/contas/([^/]+)/ajustar-saldo/': (corpo = {}, [id]) => {
      // Como o backend: a âncora vira o início de hoje, absorvendo os lançamentos de hoje.
      const c = estado.contas.find((x) => x.id === id);
      if (!c) return null;
      const deHoje = estado.transacoes
        .filter((t) => t.conta === id && t.data === HOJE)
        .reduce((soma, t) => soma + efeito(t), 0);
      Object.assign(c, {
        data_ancora: HOJE,
        saldo_centavos: Number(corpo.saldo_centavos) - deHoje,
      });
      return { ...c, saldo_centavos: saldoDaConta(estado, c) };
    },
    'GET /api/v1/contas/([^/]+)/fatura/': (_c, [id]) => ({
      conta: id,
      fechamento: '2026-12-05',
      vencimento: '2026-12-15',
      valor_centavos: 98000,
      fechada: false,
      dias_configurados: true,
    }),
    'POST /api/v1/recorrencias/': (corpo = {}) => {
      const nova = { ...BASE, id: novoId('rec'), ativa: true, ...corpo };
      estado.recorrencias.push(nova);
      const dia = String(corpo.dia_do_mes).padStart(2, '0');
      estado.ocorrencias.push({
        ...BASE,
        id: novoId('oc'),
        recorrencia: nova.id,
        nome: corpo.nome,
        tipo: corpo.tipo,
        categoria: corpo.categoria,
        mes_referencia: '2026-11-01',
        vencimento: `2026-11-${dia}`,
        valor_centavos: corpo.valor_previsto_centavos,
        status: `2026-11-${dia}` < HOJE ? 'atrasada' : 'prevista',
        transacao: null,
        paga_em: null,
        casamento_automatico: true,
      });
      return nova;
    },
    'POST /api/v1/transacoes/': (corpo = {}) => {
      const nova = transacao({
        id: novoId('t'),
        ...corpo,
        agendada: String(corpo.data) > HOJE,
      });
      // O aviso do orçamento: só se este lançamento mudou a faixa (80% ou 100%).
      const cat = estado.categorias.find((c) => c.id === corpo.categoria);
      const orc = estado.orcamentos.find(
        (o) =>
          o.mes_referencia === `${String(corpo.data).slice(0, 7)}-01` &&
          (o.categoria === cat?.id || o.categoria === cat?.categoria_pai),
      );
      const antes = orc ? progresso(estado, orc) : null;
      estado.transacoes.unshift(nova);
      const depois = orc ? progresso(estado, orc) : null;
      const mudou = depois && antes && depois.faixa !== antes.faixa && depois.faixa !== 'normal';
      return {
        ...nova,
        alerta_orcamento: mudou
          ? {
              categoria: depois.categoria,
              nome: depois.nome,
              percentual: depois.percentual,
              faixa: depois.faixa,
            }
          : null,
      };
    },
    'GET /api/v1/transacoes/(?!exportar/)([^/]+)/': (_c, [id]) =>
      estado.transacoes.find((t) => t.id === id) ?? null,
    'PATCH /api/v1/transacoes/([^/]+)/': (corpo = {}, [id]) => {
      const editada = atualizar(estado.transacoes, id, corpo);
      if (editada) editada.agendada = String(editada.data) > HOJE;
      return { ...editada, sugestao_regra: null };
    },
    'DELETE /api/v1/transacoes/([^/]+)/': (_c, [id]) => {
      const t = estado.transacoes.find((x) => x.id === id);
      for (const o of estado.ocorrencias) {
        if (o.transacao === id) Object.assign(o, { transacao: null });
      }
      if (t?.transferencia) {
        for (const x of estado.transacoes.filter((y) => y.transferencia === t.transferencia)) {
          remover(estado.transacoes, String(x.id));
        }
      } else remover(estado.transacoes, id);
    },
    'POST /api/v1/ocorrencias/([^/]+)/marcar-paga/': (corpo = {}, [id]) =>
      atualizar(estado.ocorrencias, id, {
        status: 'paga',
        paga_em: corpo.paga_em ?? HOJE,
        transacao: corpo.transacao ?? null,
        casamento_automatico: true,
      }),
    'POST /api/v1/ocorrencias/([^/]+)/desmarcar/': (_c, [id]) => {
      const o = estado.ocorrencias.find((x) => x.id === id);
      const status = String(o?.vencimento) < HOJE ? 'atrasada' : 'prevista';
      return atualizar(estado.ocorrencias, id, {
        status,
        paga_em: null,
        transacao: null,
        casamento_automatico: false,
      });
    },
    'GET /api/v1/transacoes/exportar/': (_c, _p, url): Arquivo => {
      const mes = url.searchParams.get('mes');
      const nome = mes
        ? `transacoes_${mes}.csv`
        : `transacoes_${url.searchParams.get('inicio') ?? ''}_a_${url.searchParams.get('fim') ?? ''}.csv`;
      return { arquivo: { nome, conteudo: '\ufeffData;Descrição;Categoria;Conta;Tipo;Valor\r\n' } };
    },
    // --- Categorias, regras e orçamentos (Ajustes) ------------------------------------
    'POST /api/v1/categorias/': (corpo = {}) => {
      const nova = { ...BASE, id: novoId('cat'), ativa: true, icone: '', ...corpo };
      estado.categorias.push(nova);
      return nova;
    },
    'PATCH /api/v1/categorias/([^/]+)/': (corpo, [id]) => atualizar(estado.categorias, id, corpo),
    'GET /api/v1/regras/': () => pagina(estado.regras),
    'POST /api/v1/regras/': (corpo = {}) => {
      const nova = { ...BASE, id: novoId('regra'), ...corpo };
      estado.regras.push(nova);
      return nova;
    },
    'PATCH /api/v1/regras/([^/]+)/': (corpo, [id]) => atualizar(estado.regras, id, corpo),
    'DELETE /api/v1/regras/([^/]+)/': (_c, [id]) => remover(estado.regras, id),
    'POST /api/v1/regras/previa/': (corpo = {}) => {
      const casam = estado.transacoes.filter(
        (t) => !t.categoria_definida_manualmente && regraCasa(corpo, t),
      );
      return {
        total: casam.length,
        mudariam: corpo.categoria
          ? casam.filter((t) => t.categoria !== corpo.categoria).length
          : null,
        exemplos: casam.slice(0, 5).map((t) => ({
          id: t.id,
          data: t.data,
          descricao: t.descricao,
          valor_centavos: t.valor_centavos,
          tipo: t.tipo,
        })),
      };
    },
    'POST /api/v1/regras/reordenar/': (corpo = {}) => {
      const ids = corpo.ids as string[];
      ids.forEach((id, i) => atualizar(estado.regras, id, { prioridade: ids.length - i }));
    },
    'POST /api/v1/regras/aplicar/': () => {
      const regras = [...estado.regras].sort(
        (a, b) => Number(b.prioridade ?? 0) - Number(a.prioridade ?? 0),
      );
      let alteradas = 0;
      for (const t of estado.transacoes) {
        if (t.categoria_definida_manualmente) continue;
        const regra = regras.find((r) => regraCasa(r, t));
        if (regra && t.categoria !== regra.categoria) {
          t.categoria = regra.categoria;
          alteradas += 1;
        }
      }
      return { alteradas };
    },
    'GET /api/v1/dashboard/orcamentos/': (_c, _p, url) => {
      const mes = `${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`;
      return estado.orcamentos
        .filter((o) => o.mes_referencia === mes)
        .map((o) => progresso(estado, o))
        .sort((a, b) => Number(b.percentual) - Number(a.percentual));
    },
    'POST /api/v1/orcamentos/': (corpo = {}) => {
      const { repetir, ...dados } = corpo;
      const novo = { ...BASE, id: novoId('orc'), ...dados };
      estado.orcamentos.push(novo);
      return { ...novo, meses_repetidos: repetir ? 11 : 0 };
    },
    'PATCH /api/v1/orcamentos/([^/]+)/': (corpo = {}, [id]) => {
      const { repetir, ...dados } = corpo;
      return { ...atualizar(estado.orcamentos, id, dados), meses_repetidos: repetir ? 11 : 0 };
    },
    'DELETE /api/v1/orcamentos/([^/]+)/': (_c, [id]) => remover(estado.orcamentos, id),
    'POST /api/v1/transferencias/': (corpo = {}) => {
      const grupo = novoId('trf');
      const perna = (tipo: string, contaId: unknown, outra: unknown) =>
        transacao({
          id: novoId('t'),
          conta: contaId,
          tipo,
          valor_centavos: corpo.valor_centavos,
          data: corpo.data,
          descricao: 'Pagamento de fatura',
          ignorada: true,
          transferencia: grupo,
          transferencia_conta: outra,
          agendada: String(corpo.data) > HOJE,
        });
      const saida = perna('saida', corpo.origem, corpo.destino);
      const entrada = perna('entrada', corpo.destino, corpo.origem);
      estado.transacoes.unshift(saida, entrada);
      return { saida, entrada };
    },
  };

  const responder = (requisicao: Request) => {
    const url = new URL(requisicao.url());
    const metodo = requisicao.method();
    const corpo = requisicao.postData() ? (requisicao.postDataJSON() as Json) : undefined;
    for (const [chave, rota] of Object.entries(rotas)) {
      const [m, padrao = ''] = chave.split(' ');
      if (m !== metodo) continue;
      const casou = new RegExp(`^${padrao}$`).exec(url.pathname);
      if (!casou) continue;
      chamadas.push({ metodo, caminho: url.pathname, corpo });
      const resposta = rota(corpo, casou.slice(1), url);
      if (resposta === undefined) return { status: 204, corpo: undefined };
      return { status: metodo === 'POST' ? 201 : 200, corpo: resposta };
    }
    desconhecidas.push(`${metodo} ${url.pathname}`);
    return { status: 404, corpo: { detail: 'Rota não prevista na API falsa.' } };
  };

  await page.route('**/api/**', async (route) => {
    const requisicao = route.request();
    // A resposta sai com o estado de agora, mesmo que chegue depois (atraso).
    const { status, corpo } = responder(requisicao);
    const chave = `${requisicao.method()} ${new URL(requisicao.url()).pathname}`;
    const atraso = atrasos.get(chave);
    if (atraso && atraso.vezes > 0) {
      atraso.vezes -= 1;
      await new Promise((resolver) => setTimeout(resolver, atraso.ms));
      // O app pode ter cancelado a busca enquanto isso (é o que se quer testar).
      await route
        .fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) })
        .catch(() => undefined);
      return;
    }
    if (status === 204) {
      await route.fulfill({ status });
      return;
    }
    if (corpo && typeof corpo === 'object' && 'arquivo' in corpo) {
      const { nome, conteudo } = (corpo as Arquivo).arquivo;
      await route.fulfill({
        status: 200,
        contentType: 'text/csv; charset=utf-8',
        headers: { 'Content-Disposition': `attachment; filename="${nome}"` },
        body: conteudo,
      });
      return;
    }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
  });

  // Sessão salva (refresh no localStorage), como no app instalado.
  await page.addInitScript(() => {
    localStorage.setItem('financeiro.refresh', 'refresh-e2e');
  });

  return {
    estado,
    desconhecidas,
    /** Atrasa as próximas `vezes` respostas de "MÉTODO /caminho/" (lidas na hora). */
    atrasar: (chaveRota: string, ms: number, vezes = 1) => {
      atrasos.set(chaveRota, { ms, vezes });
    },
    /** Uma transação já gravada (na conta corrente, em novembro). */
    semearTransacao: (dados: Json) => {
      const nova = transacao({ conta: 'conta-cc', tipo: 'saida', data: HOJE, ...dados });
      estado.transacoes.unshift(nova);
      return nova;
    },
    /** Uma conta (ou receita) fixa pendente em novembro, já com a ocorrência do mês. */
    semearContaFixa: (dados: { nome: string; valor: number; dia: number; categoria: string }) => {
      const recorrencia = {
        ...BASE,
        id: novoId('rec'),
        ativa: true,
        tipo: 'conta',
        nome: dados.nome,
        valor_previsto_centavos: dados.valor,
        dia_do_mes: dados.dia,
        categoria: dados.categoria,
        conta_padrao: null,
      };
      estado.recorrencias.push(recorrencia);
      estado.ocorrencias.push({
        ...BASE,
        id: novoId('oc'),
        recorrencia: recorrencia.id,
        nome: dados.nome,
        tipo: 'conta',
        categoria: dados.categoria,
        mes_referencia: '2026-11-01',
        vencimento: `2026-11-${String(dados.dia).padStart(2, '0')}`,
        valor_centavos: dados.valor,
        status: 'prevista',
        transacao: null,
        paga_em: null,
        casamento_automatico: true,
      });
    },
    chamadas: (chave: string) =>
      chamadas.filter((c) => `${c.metodo} ${c.caminho}` === chave).map((c) => c.corpo),
  };
}
