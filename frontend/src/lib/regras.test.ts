import { regra } from '@/test/fixtures';

import { moverRegra, ordenarRegras, prioridadeDaNova, textoPrevia } from './regras';

const a = regra({ id: 'a', prioridade: 1, criado_em: '2026-01-01' });
const b = regra({ id: 'b', prioridade: 3, criado_em: '2026-01-02' });
const c = regra({ id: 'c', prioridade: 1, criado_em: '2026-01-03' });

it('ordena pela prioridade e, no empate, pela mais antiga', () => {
  expect(ordenarRegras([a, c, b]).map((r) => r.id)).toEqual(['b', 'a', 'c']);
});

it('move uma casa para cima ou para baixo, sem sair da lista', () => {
  expect(moverRegra([a, b, c], 1, -1).map((r) => r.id)).toEqual(['b', 'a', 'c']);
  expect(moverRegra([a, b, c], 1, 1).map((r) => r.id)).toEqual(['a', 'c', 'b']);
  expect(moverRegra([a, b, c], 0, -1).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  expect(moverRegra([a, b, c], 2, 1).map((r) => r.id)).toEqual(['a', 'b', 'c']);
});

it('regra nova fica acima de todas', () => {
  expect(prioridadeDaNova([a, b])).toBe(4);
  expect(prioridadeDaNova([])).toBe(1);
});

it('texto da prévia', () => {
  expect(textoPrevia(0, 0)).toBe('Não pegaria nenhuma transação existente.');
  expect(textoPrevia(1, null)).toBe('Pegaria 1 transação.');
  expect(textoPrevia(12, 12)).toBe('Pegaria 12 transações.');
  expect(textoPrevia(12, 8)).toBe('Pegaria 12 transações (8 mudariam de categoria).');
  expect(textoPrevia(3, 0)).toBe('Pegaria 3 transações, que já estão nesta categoria.');
});
