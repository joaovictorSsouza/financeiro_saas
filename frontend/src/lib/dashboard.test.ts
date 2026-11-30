import {
  alertasVisiveis,
  corDoOrcamento,
  detalheDoAlertaDeOrcamento,
  faixaDoOrcamento,
  linhasDoDetalhamento,
  seloDoFimDoMes,
  textoComparacao,
} from './dashboard';

describe('textoComparacao', () => {
  it.each([
    [{ anterior: 850000, diferenca: 0, percentual: 0 }, 'igual a outubro'],
    [{ anterior: 675000, diferenca: -53500, percentual: -7.9 }, '8% menos que outubro'],
    [{ anterior: 100000, diferenca: 12000, percentual: 12 }, '12% mais que outubro'],
    [{ anterior: 100000, diferenca: 300, percentual: 0.3 }, 'igual a outubro'],
    [{ anterior: 0, diferenca: 5000, percentual: null }, 'outubro sem registros'],
  ])('%o → %s', (comparacao, esperado) => {
    expect(textoComparacao(comparacao, 'Outubro')).toBe(esperado);
  });
});

it('esconde os alertas da Pluggy', () => {
  const alertas = [
    { tipo: 'fatura_nao_ignorada', mensagem: 'a', transacao: 'x' },
    { tipo: 'conexao_com_problema', mensagem: 'b', transacao: null },
    { tipo: 'pluggy_segredo_vencendo', mensagem: 'c', transacao: null },
  ];
  expect(alertasVisiveis(alertas).map((a) => a.tipo)).toEqual(['fatura_nao_ignorada']);
});

it('cor do orçamento', () => {
  expect(corDoOrcamento(101, '#6BC4F3')).toBe('#FF8A6B');
  expect(corDoOrcamento(92, '#6BC4F3')).toBe('#F3C96B');
  expect(corDoOrcamento(80, '#6BC4F3')).toBe('#F3C96B');
  expect(corDoOrcamento(79.9, '#6BC4F3')).toBe('#6BC4F3');
  expect(corDoOrcamento(50, '#6BC4F3')).toBe('#6BC4F3');
});

describe('linhasDoDetalhamento', () => {
  const base = {
    mes: '2026-12-01',
    tipo: 'projetado' as const,
    saldo_inicio: 5,
    receitas: 250000,
    contas_e_gastos: 70500,
    faturas: 12000,
    atrasadas_receitas: 0,
    atrasadas_contas: 0,
    outros: 0,
    saldo_fim: 167505,
    a_pagar: 82500,
    a_receber: 250000,
  };

  it('soma das linhas é o saldo do fim, com sinal', () => {
    const linhas = linhasDoDetalhamento(base);
    expect(linhas.map((l) => l.chave)).toEqual(['inicio', 'receitas', 'contas', 'faturas']);
    expect(linhas.reduce((t, l) => t + l.valor, 0)).toBe(base.saldo_fim);
    expect(linhas[0]?.rotulo).toBe('Saldo no início do mês (previsto)');
  });

  it('atrasadas e outros só quando há valor, destacando as atrasadas', () => {
    const linhas = linhasDoDetalhamento({
      ...base,
      atrasadas_contas: 15000,
      atrasadas_receitas: 4000,
      outros: -300,
      saldo_fim: base.saldo_fim - 15000 + 4000 - 300,
    });
    expect(linhas.filter((l) => l.destaque).map((l) => l.valor)).toEqual([4000, -15000]);
    expect(linhas.at(-1)).toMatchObject({ chave: 'outros', valor: -300 });
    expect(linhas.reduce((t, l) => t + l.valor, 0)).toBe(base.saldo_fim - 15000 + 4000 - 300);
  });

  it('mês passado: saldo real, sem "(previsto)"', () => {
    const linhas = linhasDoDetalhamento({ ...base, tipo: 'real' });
    expect(linhas[0]?.rotulo).toBe('Saldo no início do mês');
  });
});

describe('seloDoFimDoMes', () => {
  const d = (parcial: object) =>
    ({ tipo: 'projetado', a_pagar: 0, ...parcial }) as Parameters<typeof seloDoFimDoMes>[0];
  it('"Tudo pago" só sem nada a pagar até o fim do mês', () => {
    expect(seloDoFimDoMes(d({}))).toBe('Tudo pago');
    expect(seloDoFimDoMes(d({ a_pagar: 1 }))).toBe('a pagar');
    expect(seloDoFimDoMes(d({ tipo: 'real' }))).toBe('Saldo real');
  });
});

test('faixaDoOrcamento usa o realizado: 80% alerta, 100% estourado', () => {
  expect(faixaDoOrcamento(0)).toBe('normal');
  expect(faixaDoOrcamento(79.9)).toBe('normal');
  expect(faixaDoOrcamento(80)).toBe('alerta');
  expect(faixaDoOrcamento(99.9)).toBe('alerta');
  expect(faixaDoOrcamento(100)).toBe('estourado');
  expect(faixaDoOrcamento(250)).toBe('estourado');
});

test('detalhe do alerta de orçamento no aviso do lançamento', () => {
  const base = { categoria: 'c', nome: 'Alimentação' };
  expect(detalheDoAlertaDeOrcamento(null)).toBeUndefined();
  expect(detalheDoAlertaDeOrcamento({ ...base, percentual: 84.6, faixa: 'alerta' })).toEqual({
    texto: 'Alimentação chegou a 85% do orçamento do mês.',
    tom: 'alerta',
  });
  expect(detalheDoAlertaDeOrcamento({ ...base, percentual: 105, faixa: 'estourado' })).toEqual({
    texto: 'Alimentação passou do orçamento do mês (105%).',
    tom: 'despesa',
  });
});
