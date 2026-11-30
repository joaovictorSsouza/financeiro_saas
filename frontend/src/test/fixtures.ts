import type { Categoria, Conta, Ocorrencia, Recorrencia, Resumo, Transacao } from '@/api/consultas';

const base = { criado_em: '2026-11-01T10:00:00-03:00', atualizado_em: '2026-11-01T10:00:00-03:00' };

export function conta(parcial: Partial<Conta> & { id: string; nome: string }): Conta {
  return {
    ...base,
    tipo: 'corrente',
    instituicao: '',
    saldo_centavos: 0,
    limite_centavos: null,
    ativa: true,
    manual: true,
    conexao_pluggy: null,
    pluggy_account_id: '',
    ...parcial,
  };
}

export function categoria(parcial: Partial<Categoria> & { id: string; nome: string }): Categoria {
  return {
    ...base,
    icone: '',
    cor: '#000000',
    categoria_pai: null,
    tipo: 'gasto',
    ativa: true,
    ...parcial,
  };
}

export const CATEGORIAS: Categoria[] = [
  categoria({ id: 'cat-ali', nome: 'Alimentação' }),
  categoria({ id: 'cat-mer', nome: 'Mercado', categoria_pai: 'cat-ali' }),
  categoria({ id: 'cat-tra', nome: 'Transporte' }),
  categoria({ id: 'cat-mor', nome: 'Moradia' }),
  categoria({ id: 'cat-sal', nome: 'Salário', tipo: 'receita' }),
];

export const CONTAS: Conta[] = [
  conta({ id: 'conta-cc', nome: 'Itaú', saldo_centavos: 482035 }),
  conta({
    id: 'conta-cartao',
    nome: 'Nubank',
    tipo: 'cartao_credito',
    saldo_centavos: -145000,
    limite_centavos: 600000,
  }),
];

export function transacao(parcial: Partial<Transacao> & { id: string }): Transacao {
  return {
    ...base,
    conta: 'conta-cc',
    data: '2026-11-27',
    descricao: 'Compra',
    descricao_original: '',
    valor_centavos: 1000,
    tipo: 'saida',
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
    ...parcial,
  };
}

export function recorrencia(
  parcial: Partial<Recorrencia> & { id: string; nome: string },
): Recorrencia {
  return {
    ...base,
    tipo: 'conta',
    valor_previsto_centavos: 10000,
    dia_do_mes: 10,
    categoria: 'cat-mor',
    conta_padrao: null,
    inicio: '2026-01-01',
    fim: null,
    total_parcelas: null,
    ativa: true,
    ...parcial,
  };
}

export function ocorrencia(
  parcial: Partial<Ocorrencia> & { id: string; nome: string },
): Ocorrencia {
  return {
    ...base,
    recorrencia: `rec-${parcial.id}`,
    tipo: 'conta',
    categoria: 'cat-mor',
    mes_referencia: '2026-11-01',
    vencimento: '2026-11-30',
    valor_centavos: 10000,
    status: 'prevista',
    transacao: null,
    paga_em: null,
    casamento_automatico: true,
    ...parcial,
  };
}

export function resumo(parcial: Partial<Resumo> = {}): Resumo {
  return {
    mes: '2026-11-01',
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
    saldo_previsto_fim_mes: 307035,
    gastos_por_categoria: [],
    proximas_contas: [],
    orcamentos: [],
    maiores_gastos: [],
    alertas: [],
    ultima_sincronizacao: null,
    conexoes_bancarias: [],
    ...parcial,
  };
}
