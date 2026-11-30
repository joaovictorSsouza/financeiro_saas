import {
  agruparMenores,
  alturasDasBarras,
  fatiasDaRosca,
  partesDaBarra,
  partesDaFatia,
  percentualInteiro,
} from './graficos';

describe('fatiasDaRosca', () => {
  it('divide a circunferência proporcionalmente', () => {
    const fatias = fatiasDaRosca(
      [
        { item: 'a', valor: 300 },
        { item: 'b', valor: 100 },
      ],
      100,
    );
    expect(fatias).toEqual([
      { item: 'a', valor: 300, inicio: 0, comprimento: 75 },
      { item: 'b', valor: 100, inicio: 75, comprimento: 25 },
    ]);
  });

  it('ignora zeros e negativos; vazio sem total', () => {
    expect(fatiasDaRosca([{ item: 'a', valor: 0 }], 100)).toEqual([]);
    expect(
      fatiasDaRosca(
        [
          { item: 'a', valor: 10 },
          { item: 'b', valor: -5 },
        ],
        100,
      ),
    ).toHaveLength(1);
  });

  it('desconta a lacuna entre fatias, mas não numa fatia única', () => {
    expect(fatiasDaRosca([{ item: 'a', valor: 1 }], 100, 2)[0]!.comprimento).toBe(100);
    expect(
      fatiasDaRosca(
        [
          { item: 'a', valor: 1 },
          { item: 'b', valor: 1 },
        ],
        100,
        2,
      ).map((f) => f.comprimento),
    ).toEqual([48, 48]);
  });
});

describe('agruparMenores', () => {
  const itens = [5, 50, 10, 1, 30, 4].map((v, i) => ({ nome: `c${i}`, total_centavos: v }));

  it('mantém os maiores e soma o resto em "Outros"', () => {
    const grupos = agruparMenores(itens, 4, (total) => ({ nome: 'Outros', total_centavos: total }));
    expect(grupos.map((g) => [g.nome, g.total_centavos])).toEqual([
      ['c1', 50],
      ['c4', 30],
      ['c2', 10],
      ['Outros', 10],
    ]);
  });

  it('não agrupa quando cabe', () => {
    expect(agruparMenores(itens, 6, () => ({ nome: 'x', total_centavos: 0 }))).toHaveLength(6);
  });
});

it('percentual inteiro', () => {
  expect(percentualInteiro(1, 3)).toBe(33);
  expect(percentualInteiro(5, 0)).toBe(0);
});

it('alturas das barras', () => {
  expect(alturasDasBarras([100, 50, 0, 1], 100)).toEqual([100, 50, 0, 4]);
  expect(alturasDasBarras([0, 0], 100)).toEqual([0, 0]);
});

describe('partesDaFatia', () => {
  it('divide a fatia entre realizado e previsto', () => {
    expect(partesDaFatia(40, 1000, 250)).toEqual({ cheio: 30, claro: 10 });
    expect(partesDaFatia(40, 1000, 0)).toEqual({ cheio: 40, claro: 0 });
    expect(partesDaFatia(40, 1000, 1000)).toEqual({ cheio: 0, claro: 40 });
  });

  it('limita o previsto ao total (estorno agendado ou realizado negativo)', () => {
    expect(partesDaFatia(40, 1000, -100)).toEqual({ cheio: 40, claro: 0 });
    expect(partesDaFatia(40, 1000, 1500)).toEqual({ cheio: 0, claro: 40 });
    expect(partesDaFatia(40, 0, 10)).toEqual({ cheio: 0, claro: 0 });
  });
});

describe('partesDaBarra', () => {
  it('previsto depois do realizado, sem passar de 100', () => {
    expect(partesDaBarra(70, 40)).toEqual({ cheio: 70, claro: 30 });
    expect(partesDaBarra(20, 30)).toEqual({ cheio: 20, claro: 30 });
    expect(partesDaBarra(120, 10)).toEqual({ cheio: 100, claro: 0 });
    expect(partesDaBarra(-5)).toEqual({ cheio: 0, claro: 0 });
  });
});
