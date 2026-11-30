import { QueryClient } from '@tanstack/react-query';

import { transacao } from '@/test/fixtures';

import { chaves, filtrosPadrao } from './consultas';
import {
  dataNoCache,
  evolucaoIncluiAlgum,
  invalidarAposOcorrencia,
  invalidarAposTransacao,
  mesesDoCasamento,
} from './invalidacao';

function clienteComTudo() {
  const cliente = new QueryClient();
  const chavesUsadas = [
    chaves.listaTransacoes(filtrosPadrao('2026-10')),
    chaves.listaTransacoes(filtrosPadrao('2026-11')),
    chaves.listaTransacoes({ ...filtrosPadrao('2026-11'), busca: 'mercado' }),
    chaves.semCategoria('2026-10'),
    chaves.semCategoria('2026-11'),
    chaves.transacao('t1'),
    chaves.transacao('t2'),
    chaves.contas,
    chaves.categorias,
    chaves.recorrencias,
    chaves.resumo('2026-09'),
    chaves.resumo('2026-11'),
    chaves.fimDoMes('2027-01'),
    chaves.evolucao('2026-11'),
    chaves.evolucao('2027-04'),
    chaves.evolucao('2027-05'),
    chaves.ocorrenciasDoMes('2026-08'),
    chaves.ocorrenciasDoMes('2026-10'),
    chaves.ocorrenciasDoMes('2026-11'),
    chaves.ocorrenciasDoMes('2026-12'),
  ];
  for (const chave of chavesUsadas) cliente.setQueryData(chave, {});
  const invalidadas = () =>
    new Set(
      cliente
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.isInvalidated)
        .map((q) => JSON.stringify(q.queryKey)),
    );
  return { cliente, invalidadas };
}

describe('invalidação certeira', () => {
  it('casamento olha 5 dias para os lados (pode pegar o mês vizinho)', () => {
    expect(mesesDoCasamento(['2026-11-15'])).toEqual(new Set(['2026-11']));
    expect(mesesDoCasamento(['2026-11-02'])).toEqual(new Set(['2026-10', '2026-11']));
    expect(mesesDoCasamento(['2026-11-28'])).toEqual(new Set(['2026-11', '2026-12']));
  });

  it('a evolução que termina em um mês cobre os 6 meses até ele', () => {
    expect(evolucaoIncluiAlgum('2026-11', new Set(['2026-11']))).toBe(true);
    expect(evolucaoIncluiAlgum('2027-04', new Set(['2026-11']))).toBe(true);
    expect(evolucaoIncluiAlgum('2027-05', new Set(['2026-11']))).toBe(false);
    expect(evolucaoIncluiAlgum('2026-10', new Set(['2026-11']))).toBe(false);
  });

  it('transação de 15/11: só o que envolve novembro (e todos os resumos)', async () => {
    const { cliente, invalidadas } = clienteComTudo();
    await invalidarAposTransacao(cliente, ['2026-11-15'], 't1');
    const k = (c: readonly unknown[]) => JSON.stringify(c);
    expect(invalidadas()).toEqual(
      new Set([
        k(chaves.listaTransacoes(filtrosPadrao('2026-11'))),
        k(chaves.listaTransacoes({ ...filtrosPadrao('2026-11'), busca: 'mercado' })),
        k(chaves.semCategoria('2026-11')),
        k(chaves.transacao('t1')),
        k(chaves.contas),
        k(chaves.resumo('2026-09')),
        k(chaves.resumo('2026-11')),
        k(chaves.fimDoMes('2027-01')), // o fim de um mês futuro acumula os anteriores
        k(chaves.evolucao('2026-11')),
        k(chaves.evolucao('2027-04')),
        k(chaves.ocorrenciasDoMes('2026-11')),
      ]),
    );
  });

  it('edição que muda de mês invalida os dois meses', async () => {
    const { cliente, invalidadas } = clienteComTudo();
    await invalidarAposTransacao(cliente, ['2026-10-15', '2026-11-15'], 't1');
    const k = (c: readonly unknown[]) => JSON.stringify(c);
    expect(invalidadas()).toContain(k(chaves.listaTransacoes(filtrosPadrao('2026-10'))));
    expect(invalidadas()).toContain(k(chaves.ocorrenciasDoMes('2026-10')));
    expect(invalidadas()).not.toContain(k(chaves.ocorrenciasDoMes('2026-08')));
  });

  it('sem saber o mês, invalida tudo o que uma transação pode mexer', async () => {
    const { cliente, invalidadas } = clienteComTudo();
    await invalidarAposTransacao(cliente, []);
    expect(invalidadas().size).toBe(18); // tudo menos categorias e recorrências
  });

  it('marcar como paga: só as ocorrências do mês e os resumos', async () => {
    const { cliente, invalidadas } = clienteComTudo();
    await invalidarAposOcorrencia(cliente, '2026-11');
    const k = (c: readonly unknown[]) => JSON.stringify(c);
    expect(invalidadas()).toEqual(
      new Set([
        k(chaves.ocorrenciasDoMes('2026-11')),
        k(chaves.resumo('2026-09')),
        k(chaves.resumo('2026-11')),
        k(chaves.fimDoMes('2027-01')),
      ]),
    );
  });

  it('acha a data de uma transação (ou parte) no cache', () => {
    const cliente = new QueryClient();
    cliente.setQueryData(chaves.listaTransacoes(filtrosPadrao('2026-11')), {
      pages: [{ results: [transacao({ id: 't1', data: '2026-11-03' })] }],
      pageParams: [1],
    });
    cliente.setQueryData(chaves.transacao('t9'), transacao({ id: 't9', data: '2026-10-01' }));
    expect(dataNoCache(cliente, 't1')).toBe('2026-11-03');
    expect(dataNoCache(cliente, 't9')).toBe('2026-10-01');
    expect(dataNoCache(cliente, 'outra')).toBeUndefined();
  });
});
