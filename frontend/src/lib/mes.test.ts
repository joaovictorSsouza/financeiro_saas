import {
  diferencaEmMeses,
  ehMes,
  mesAtual,
  mesDaData,
  rotuloMes,
  rotuloMesCurto,
  somarMeses,
  type Mes,
} from './mes';

describe('mes', () => {
  it('valida o formato AAAA-MM', () => {
    expect(ehMes('2026-11')).toBe(true);
    expect(ehMes('2026-1')).toBe(false);
    expect(ehMes('2026-13')).toBe(false);
    expect(ehMes('2026-00')).toBe(false);
    expect(ehMes(202611)).toBe(false);
  });

  it('mês atual usa o fuso local', () => {
    expect(mesAtual(new Date(2026, 10, 30, 23, 59))).toBe('2026-11');
    expect(mesAtual(new Date(2027, 0, 1, 0, 1))).toBe('2027-01');
  });

  it.each<[Mes, number, Mes]>([
    ['2026-11', 1, '2026-12'],
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-11', -5, '2026-06'],
    ['2026-11', -23, '2024-12'],
    ['2026-11', 14, '2028-01'],
    ['2026-11', 0, '2026-11'],
  ])('%s + %i = %s', (mes, quantidade, esperado) => {
    expect(somarMeses(mes, quantidade)).toBe(esperado);
  });

  it('diferença em meses', () => {
    expect(diferencaEmMeses('2026-06', '2026-11')).toBe(5);
    expect(diferencaEmMeses('2027-01', '2026-12')).toBe(-1);
  });

  it('rótulos', () => {
    expect(rotuloMes('2026-11')).toBe('Novembro 2026');
    expect(rotuloMes('2026-03')).toBe('Março 2026');
    expect(rotuloMesCurto('2026-03')).toBe('mar');
  });

  it('mês de uma data', () => {
    expect(mesDaData('2026-11-27')).toBe('2026-11');
    expect(() => mesDaData('27/11/2026')).toThrow(RangeError);
  });
});
