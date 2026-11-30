import { iniciais } from './texto';

it('iniciais sem acento e em maiúsculas', () => {
  expect(iniciais('Alimentação')).toBe('AL');
  expect(iniciais('  água ')).toBe('AG');
});
