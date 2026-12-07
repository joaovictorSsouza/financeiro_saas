import { describe, expect, it } from 'vitest';

import {
  anteriorAoAjuste,
  previaDoAjuste,
  seloDaPosicao,
  temContaDeCaixa,
  textoFaltam,
  type Posicao,
} from './posicao';

const posicao = (extra: Partial<Posicao> = {}): Posicao => ({
  mes: '2026-11-01',
  tipo: 'atual',
  saldo_atual: 130_000,
  saldo_inicio: 0,
  inicio_estimado_ate: null,
  comprometido: { contas_do_mes: 40_000, atrasadas: 0, gastos_futuros: 0, faturas: 0 },
  comprometido_total: 40_000,
  a_receber: 0,
  outros: 0,
  disponivel: 90_000,
  fim_do_mes_projetado: 90_000,
  ...extra,
});

describe('textoFaltam', () => {
  it('só com disponível negativo', () => {
    expect(textoFaltam(90_000)).toBeNull();
    expect(textoFaltam(0)).toBeNull();
    expect(textoFaltam(null)).toBeNull();
    expect(textoFaltam(-12_345)).toMatch(
      /^Faltam R\$\s123,45 para cobrir o que você já vai pagar$/,
    );
  });
});

describe('seloDaPosicao', () => {
  it('a pagar, tudo pago e saldo real', () => {
    expect(seloDaPosicao(posicao())).toMatch(/^R\$\s400 a pagar$/);
    expect(seloDaPosicao(posicao({ comprometido_total: 0 }))).toBe('Tudo pago');
    expect(seloDaPosicao(posicao({ tipo: 'passado' }))).toBe('Saldo real');
  });
});

describe('temContaDeCaixa', () => {
  const conta = (tipo: 'corrente' | 'cartao_credito', ativa = true) =>
    ({ id: tipo, nome: tipo, tipo, ativa }) as never;
  it('ignora cartões e desativadas', () => {
    expect(temContaDeCaixa([])).toBe(false);
    expect(temContaDeCaixa([conta('cartao_credito')])).toBe(false);
    expect(temContaDeCaixa([conta('corrente', false)])).toBe(false);
    expect(temContaDeCaixa([conta('cartao_credito'), conta('corrente')])).toBe(true);
  });
});

describe('anteriorAoAjuste', () => {
  it('compara com a data da âncora', () => {
    const conta = { data_ancora: '2026-11-20' };
    expect(anteriorAoAjuste('2026-11-19', conta)).toBe(true);
    expect(anteriorAoAjuste('2026-11-20', conta)).toBe(false);
    expect(anteriorAoAjuste('2026-11-19', { data_ancora: null })).toBe(false);
    expect(anteriorAoAjuste('2026-11-19', undefined)).toBe(false);
  });
});

describe('previaDoAjuste', () => {
  it('conta de caixa: saldo atual e disponível mudam pela diferença (caso real)', () => {
    const p = posicao({ saldo_atual: 5, disponivel: 5 - 40_000 });
    expect(previaDoAjuste({ tipo: 'corrente', saldo_centavos: 5 }, 130_000, p)).toEqual({
      contaAntes: 5,
      contaDepois: 130_000,
      saldoAtualAntes: 5,
      saldoAtualDepois: 130_000,
      disponivelAntes: -39_995,
      disponivelDepois: 90_000,
    });
  });

  it('cartão: só a conta', () => {
    const previa = previaDoAjuste(
      { tipo: 'cartao_credito', saldo_centavos: -100 },
      -500,
      posicao(),
    );
    expect(previa.contaDepois).toBe(-500);
    expect(previa.disponivelDepois).toBeNull();
    expect(previa.saldoAtualDepois).toBeNull();
  });
});
