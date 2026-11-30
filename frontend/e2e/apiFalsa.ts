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
      alertas: [{ tipo: 'fatura_nao_ignorada', mensagem: DESCRICAO_LONGA, transacao: null }],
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

type Estado = {
  contas: Json[];
  categorias: Json[];
  recorrencias: Json[];
  ocorrencias: Json[];
  transacoes: Json[];
};

/** Muitas linhas (para rolar) com textos e valores longos. */
function semearDadosLongos(estado: Estado) {
  estado.categorias.push(categoria('cat-longa', DESCRICAO_LONGA, 'gasto'));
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
  };
  if (longos) semearDadosLongos(estado);
  const chamadas: Chamada[] = [];
  const desconhecidas: string[] = [];

  const rotas: Record<string, (corpo: Json | undefined, params: string[], url: URL) => unknown> = {
    'POST /api/v1/auth/refresh/': () => ({ access: 'access-e2e', refresh: 'refresh-e2e' }),
    'GET /api/v1/me/': () => ({ id: 'u1', email: 'eu@exemplo.com', nome: 'Ana Souza' }),
    'GET /api/v1/contas/': () => pagina(estado.contas),
    'GET /api/v1/categorias/': () => pagina(estado.categorias),
    'GET /api/v1/recorrencias/': () => pagina(estado.recorrencias),
    'GET /api/v1/ocorrencias/': () => pagina(estado.ocorrencias),
    'GET /api/v1/transacoes/': () => pagina(estado.transacoes),
    'GET /api/v1/dashboard/resumo/': (_c, _p, url) =>
      resumo(`${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`, longos),
    'GET /api/v1/dashboard/fim-do-mes/': (_c, _p, url) => {
      const mes = `${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`;
      const nome = longos ? DESCRICAO_LONGA : 'Aluguel';
      const valor = longos ? VALOR_LONGO : 180000;
      return {
        detalhamento: resumo(mes, longos).fim_do_mes,
        agendadas: [
          {
            transacao: 't-ag',
            data: '2026-11-29',
            descricao: nome,
            valor_centavos: valor,
            tipo: 'saida',
            conta: 'conta-cc',
            ignorada: false,
            transferencia: false,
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
    'GET /api/v1/dashboard/evolucao/': () =>
      ['06', '07', '08', '09', '10', '11'].map((m) => ({
        mes: `2026-${m}-01`,
        receitas: 850000,
        despesas: 600000,
        resultado: 250000,
      })),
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
      estado.transacoes.unshift(nova);
      return nova;
    },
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
      return { status: metodo === 'POST' ? 201 : 200, corpo: rota(corpo, casou.slice(1), url) };
    }
    desconhecidas.push(`${metodo} ${url.pathname}`);
    return { status: 404, corpo: { detail: 'Rota não prevista na API falsa.' } };
  };

  await page.route('**/api/**', async (route) => {
    const { status, corpo } = responder(route.request());
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
  });

  // Sessão salva (refresh no localStorage), como no app instalado.
  await page.addInitScript(() => {
    localStorage.setItem('financeiro.refresh', 'refresh-e2e');
  });

  return {
    estado,
    desconhecidas,
    chamadas: (chave: string) =>
      chamadas.filter((c) => `${c.metodo} ${c.caminho}` === chave).map((c) => c.corpo),
  };
}
