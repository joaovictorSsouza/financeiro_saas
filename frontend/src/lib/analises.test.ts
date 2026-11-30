import { larguraRelativa, partesDaFrase, textoVariacao, tomVariacao } from './analises';

it('variação em texto, com o sinal tipográfico', () => {
  expect(textoVariacao(-22.4)).toBe('−22%');
  expect(textoVariacao(9)).toBe('+9%');
  expect(textoVariacao(0.3)).toBe('0%');
  expect(textoVariacao(null)).toBe('novo');
});

it('tom: gastar menos é bom', () => {
  expect(tomVariacao(-5)).toBe('destaque');
  expect(tomVariacao(15)).toBe('despesa');
  expect(tomVariacao(0.2)).toBe('neutro');
  expect(tomVariacao(null)).toBe('neutro');
});

it('largura relativa à maior categoria, com um mínimo visível', () => {
  expect(larguraRelativa(50, 200)).toBe(25);
  expect(larguraRelativa(1, 1000)).toBe(2);
  expect(larguraRelativa(0, 100)).toBe(0);
  expect(larguraRelativa(-10, 100)).toBe(0);
  expect(larguraRelativa(10, 0)).toBe(0);
});

it('divide a frase no trecho em destaque', () => {
  expect(partesDaFrase('Você gastou R$ 535 a menos que em outubro.', 'R$ 535 a menos')).toEqual([
    'Você gastou ',
    'R$ 535 a menos',
    ' que em outubro.',
  ]);
  expect(partesDaFrase('Nenhum gasto.', '')).toEqual(['Nenhum gasto.', '', '']);
});
