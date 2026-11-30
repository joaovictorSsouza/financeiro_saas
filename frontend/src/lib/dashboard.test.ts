import { alertasVisiveis, corDoOrcamento, textoComparacao } from './dashboard';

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
  expect(corDoOrcamento(50, '#6BC4F3')).toBe('#6BC4F3');
});
