import type { Transacao } from '@/api/consultas';

import { agruparPorDia, efeitoNoTotal } from './transacoes';

const t = (data: string, valor: number, tipo: 'entrada' | 'saida' = 'saida', ignorada = false) =>
  ({ id: `${data}-${valor}`, data, valor_centavos: valor, tipo, ignorada }) as Transacao;

describe('agruparPorDia', () => {
  it('agrupa dias consecutivos e soma entradas menos saídas, sem as ignoradas', () => {
    const grupos = agruparPorDia([
      t('2026-11-27', 5490),
      t('2026-11-27', 2340),
      t('2026-11-26', 15640),
      t('2026-11-26', 100000, 'entrada'),
      t('2026-11-25', 50000, 'saida', true),
    ]);
    expect(grupos.map((g) => [g.data, g.total, g.transacoes.length])).toEqual([
      ['2026-11-27', -7830, 2],
      ['2026-11-26', 84360, 2],
      ['2026-11-25', 0, 1],
    ]);
  });

  it('lista vazia', () => {
    expect(agruparPorDia([])).toEqual([]);
  });
});

it('efeito no total', () => {
  expect(efeitoNoTotal(t('2026-11-01', 100))).toBe(-100);
  expect(efeitoNoTotal(t('2026-11-01', 100, 'entrada'))).toBe(100);
  expect(efeitoNoTotal(t('2026-11-01', 100, 'entrada', true))).toBe(0);
});
