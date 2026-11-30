import { iniciais, normalizar } from './texto';

it('iniciais sem acento e em maiúsculas', () => {
  expect(iniciais('Alimentação')).toBe('AL');
  expect(iniciais('  água ')).toBe('AG');
});

it('normaliza acentos, caixa e espaços', () => {
  expect(normalizar('  Saúde ')).toBe('saude');
  expect(normalizar('Educação')).toBe('educacao');
});
