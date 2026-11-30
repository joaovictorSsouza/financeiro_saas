import type { Query, QueryClient } from '@tanstack/react-query';

import { lerData, paraISO } from '@/lib/datas';
import { diferencaEmMeses, mesDaData, type Mes } from '@/lib/mes';

import { chaves, type FiltrosTransacoes, type Transacao } from './consultas';

/**
 * Invalidação certeira depois das mutações. `invalidateQueries` só refaz na hora as consultas
 * que estão na tela; as outras ficam "velhas" e são buscadas quando a tela abrir. Por isso o
 * que importa é não marcar à toa o que não mudou (outros meses de transações e ocorrências,
 * evoluções que não incluem o mês).
 */

/** Folga do casamento automático (backend: TOLERANCIA_DIAS). */
const FOLGA_CASAMENTO_DIAS = 5;
/** Meses da evolução no dashboard (consultas.evolucao). */
const MESES_EVOLUCAO = 6;

function somarDias(data: string, dias: number): string {
  const d = lerData(data);
  d.setDate(d.getDate() + dias);
  return paraISO(d);
}

/** Meses das datas informadas (sem repetição). */
export function mesesDasDatas(datas: readonly string[]): Set<Mes> {
  return new Set(datas.map(mesDaData));
}

/** Meses cujas ocorrências podem casar com uma transação nestas datas (±5 dias). */
export function mesesDoCasamento(datas: readonly string[]): Set<Mes> {
  return mesesDasDatas(
    datas.flatMap((d) => [
      somarDias(d, -FOLGA_CASAMENTO_DIAS),
      d,
      somarDias(d, FOLGA_CASAMENTO_DIAS),
    ]),
  );
}

/** A evolução que termina em `ate` cobre os 6 meses até ele. */
export function evolucaoIncluiAlgum(ate: Mes, meses: ReadonlySet<Mes>): boolean {
  for (const mes of meses) {
    const distancia = diferencaEmMeses(mes, ate);
    if (distancia >= 0 && distancia < MESES_EVOLUCAO) return true;
  }
  return false;
}

function chaveComMes(query: Query, meses: ReadonlySet<Mes>, posicao: number): boolean {
  const valor = query.queryKey[posicao];
  return typeof valor === 'string' && meses.has(valor as Mes);
}

/**
 * Depois de criar, editar ou apagar uma transação. `datas` são a data anterior e a nova (uma
 * edição pode mudar o mês). Sem datas (não se sabe o mês), invalida todos os meses.
 */
export function invalidarAposTransacao(
  cliente: QueryClient,
  datas: readonly string[],
  id?: string,
): Promise<unknown> {
  if (datas.length === 0) {
    return Promise.all(
      [
        chaves.transacoes,
        chaves.contas,
        chaves.dashboard,
        chaves.ocorrencias,
        chaves.orcamentos,
      ].map((queryKey) => cliente.invalidateQueries({ queryKey })),
    );
  }
  const meses = mesesDasDatas(datas);
  const casamento = mesesDoCasamento(datas);
  return Promise.all([
    cliente.invalidateQueries({
      queryKey: ['transacoes', 'lista'],
      predicate: (q) => meses.has((q.queryKey[2] as FiltrosTransacoes | undefined)?.mes as Mes),
    }),
    cliente.invalidateQueries({
      queryKey: ['transacoes', 'sem-categoria'],
      predicate: (q) => chaveComMes(q, meses, 2),
    }),
    id ? cliente.invalidateQueries({ queryKey: chaves.transacao(id) }) : null,
    // O saldo das contas muda.
    cliente.invalidateQueries({ queryKey: chaves.contas }),
    // Todo resumo mostra o saldo de hoje e as próximas contas, e o fim de qualquer mês
    // futuro acumula os anteriores: vale para todos os meses.
    cliente.invalidateQueries({ queryKey: ['dashboard', 'resumo'] }),
    cliente.invalidateQueries({ queryKey: ['dashboard', 'fim-do-mes'] }),
    // Cobrem vários meses (até 12 na evolução e o ano anterior): todas.
    cliente.invalidateQueries({ queryKey: ['dashboard', 'analises'] }),
    cliente.invalidateQueries({
      queryKey: ['dashboard', 'evolucao'],
      predicate: (q) => evolucaoIncluiAlgum(q.queryKey[2] as Mes, meses),
    }),
    cliente.invalidateQueries({
      queryKey: chaves.ocorrencias,
      predicate: (q) => chaveComMes(q, casamento, 1),
    }),
    // Gasto realizado e previsto dos orçamentos do mês (e a prévia das regras).
    cliente.invalidateQueries({
      queryKey: chaves.orcamentos,
      predicate: (q) => chaveComMes(q, meses, 1),
    }),
    cliente.invalidateQueries({ queryKey: ['regras', 'previa'] }),
  ]);
}

/** Depois de marcar ou desmarcar uma ocorrência: só aquele mês (e os resumos). */
export function invalidarAposOcorrencia(cliente: QueryClient, mes: Mes): Promise<unknown> {
  return Promise.all([
    cliente.invalidateQueries({ queryKey: chaves.ocorrenciasDoMes(mes) }),
    // "Só marcar" conta como gasto realizado; desmarcar volta a previsto.
    cliente.invalidateQueries({ queryKey: chaves.orcamentosDoMes(mes) }),
    cliente.invalidateQueries({ queryKey: ['dashboard', 'resumo'] }),
    cliente.invalidateQueries({ queryKey: ['dashboard', 'fim-do-mes'] }),
    cliente.invalidateQueries({ queryKey: ['dashboard', 'analises'] }),
  ]);
}

/** A data de uma transação que já está no cache (lista ou detalhe), para saber o mês. */
export function dataNoCache(cliente: QueryClient, id: string): string | undefined {
  const detalhe = cliente.getQueryData<Transacao>(chaves.transacao(id));
  if (detalhe) return detalhe.data;
  for (const [, dados] of cliente.getQueriesData<{ pages: { results: Transacao[] }[] }>({
    queryKey: ['transacoes', 'lista'],
  })) {
    for (const pagina of dados?.pages ?? []) {
      const achada = pagina.results.find((t) => t.id === id || t.partes.some((p) => p.id === id));
      if (achada) return achada.data;
    }
  }
  return undefined;
}
