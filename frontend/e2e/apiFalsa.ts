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

function resumo(mes: string) {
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
  return {
    mes,
    saldo_atual: 482035,
    receitas_mes: 850000,
    despesas_mes: 621500,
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

export type Chamada = { metodo: string; caminho: string; corpo: Json | undefined };

export async function instalarApiFalsa(page: Page) {
  let sequencia = 0;
  const novoId = (prefixo: string) => `${prefixo}-${String(++sequencia)}`;

  const estado = {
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
    recorrencias: [] as Json[],
    ocorrencias: [] as Json[],
    transacoes: [] as Json[],
  };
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
      resumo(`${url.searchParams.get('mes') ?? HOJE.slice(0, 7)}-01`),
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
