import { nomeDoArquivo } from './exportacao';

it('nome do arquivo vem do Content-Disposition, ou do período', () => {
  expect(nomeDoArquivo('attachment; filename="transacoes_2026-11.csv"', { mes: '2026-11' })).toBe(
    'transacoes_2026-11.csv',
  );
  expect(nomeDoArquivo(null, { mes: '2026-10' })).toBe('transacoes_2026-10.csv');
  expect(nomeDoArquivo('', { inicio: '2026-01-01', fim: '2026-03-31' })).toBe(
    'transacoes_2026-01-01_a_2026-03-31.csv',
  );
});
