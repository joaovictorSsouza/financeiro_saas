import {
  centavosParaCampo,
  formatarCentavos,
  lerValor,
  mascararValor,
  somarCentavos,
} from './dinheiro';

const nb = (s: string) => s.replace(/ /g, '\u00a0');

describe('formatarCentavos', () => {
  it.each([
    [0, 'R$ 0,00'],
    [5, 'R$ 0,05'],
    [99, 'R$ 0,99'],
    [100, 'R$ 1,00'],
    [123456, 'R$ 1.234,56'],
    [307035, 'R$ 3.070,35'],
    [123456789012, 'R$ 1.234.567.890,12'],
  ])('%i → %s', (centavos, esperado) => {
    expect(formatarCentavos(centavos)).toBe(nb(esperado));
  });

  it('negativo usa o sinal de menos tipográfico', () => {
    expect(formatarCentavos(-5490)).toBe(nb('\u2212 R$ 54,90'));
  });

  it('sinal "sempre" mostra o + nos positivos', () => {
    expect(formatarCentavos(850000, { sinal: 'sempre' })).toBe(nb('+ R$ 8.500,00'));
  });

  it('sinal "nunca" mostra o valor absoluto', () => {
    expect(formatarCentavos(-5490, { sinal: 'nunca' })).toBe(nb('R$ 54,90'));
  });

  it('compacto omite ,00 só quando o valor é inteiro', () => {
    expect(formatarCentavos(850000, { compacto: true })).toBe(nb('R$ 8.500'));
    expect(formatarCentavos(850050, { compacto: true })).toBe(nb('R$ 8.500,50'));
  });

  it('sem moeda', () => {
    expect(formatarCentavos(3250, { semMoeda: true })).toBe('32,50');
  });

  it('recusa valores que não são inteiros', () => {
    expect(() => formatarCentavos(10.5)).toThrow(RangeError);
    expect(() => formatarCentavos(Number.NaN)).toThrow(RangeError);
  });
});

describe('somarCentavos', () => {
  it('soma inteiros sem erro de ponto flutuante', () => {
    // 0,10 + 0,20 em float daria 0,30000000000000004.
    expect(somarCentavos([10, 20])).toBe(30);
    expect(somarCentavos([])).toBe(0);
    expect(somarCentavos([-5490, 2340, 10000])).toBe(6850);
  });

  it('detecta estouro', () => {
    expect(() => somarCentavos([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });
});

describe('lerValor', () => {
  it.each([
    ['32,50', 3250],
    ['32,5', 3250],
    ['32,', 3200],
    ['32', 3200],
    ['0,99', 99],
    [',5', 50],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['32.50', 3250],
    ['32.5', 3250],
    ['R$ 1.234,56', 123456],
    ['R$\u00a010', 1000],
    ['0,1', 10],
  ])('%s → %i', (texto, esperado) => {
    expect(lerValor(texto)).toBe(esperado);
  });

  it.each(['', 'abc', '1,234,5', '12,345', '-5', '1e3'])('"%s" é inválido', (texto) => {
    expect(lerValor(texto)).toBeNull();
  });

  it('0,1 + 0,2 lidos e somados dão exatamente 30 centavos', () => {
    expect(somarCentavos([lerValor('0,1')!, lerValor('0,2')!])).toBe(30);
  });
});

describe('mascararValor', () => {
  it.each([
    ['', ''],
    ['3', '3'],
    ['3250', '3.250'],
    ['123456', '123.456'],
    ['1234,5', '1.234,5'],
    ['1234,567', '1.234,56'],
    ['32.', '32,'],
    ['1.234.', '1.234,'],
    ['1.23', '123'],
    [',', '0,'],
    ['007', '7'],
    ['1,2,3', '1,23'],
    ['R$ 12a', '12'],
    ['1.234', '1.234'],
    ['1.2345', '12.345'],
  ])('"%s" → "%s"', (texto, esperado) => {
    expect(mascararValor(texto)).toBe(esperado);
  });
});

describe('centavosParaCampo', () => {
  it('converte para o formato do campo', () => {
    expect(centavosParaCampo(123456)).toBe('1.234,56');
    expect(centavosParaCampo(null)).toBe('');
  });
});
