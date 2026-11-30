import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';

import type { Mes } from '@/lib/mes';

import { api, type Esquemas } from './cliente';
import { exigir } from './erros';

export type Conta = Esquemas['ContaFinanceira'];
export type Categoria = Esquemas['Categoria'];
export type Transacao = Esquemas['Transacao'];
export type Recorrencia = Esquemas['Recorrencia'];
export type Ocorrencia = Esquemas['Ocorrencia'];
export type Resumo = Esquemas['Resumo'];
export type EvolucaoMes = Esquemas['EvolucaoMes'];

/** Listas pequenas (contas, categorias, recorrências) vêm numa página só. */
const PAGINA_GRANDE = 200;
/** Transações vêm de 100 em 100 ("Carregar mais"). */
const PAGINA_TRANSACOES = 100;

export type FiltrosTransacoes = {
  mes: Mes;
  busca?: string | undefined;
  conta?: string | undefined;
  categoria?: string | undefined;
  semCategoria?: boolean | undefined;
};

/**
 * Chaves do cache. Cada grupo começa com um nome fixo, para invalidar tudo de um assunto
 * com `invalidateQueries({ queryKey: ['transacoes'] })`.
 */
export const chaves = {
  me: ['me'] as const,
  contas: ['contas'] as const,
  categorias: ['categorias'] as const,
  transacoes: ['transacoes'] as const,
  listaTransacoes: (filtros: FiltrosTransacoes) => ['transacoes', 'lista', filtros] as const,
  semCategoria: (mes: Mes) => ['transacoes', 'sem-categoria', mes] as const,
  transacao: (id: string) => ['transacoes', 'detalhe', id] as const,
  recorrencias: ['recorrencias'] as const,
  ocorrencias: ['ocorrencias'] as const,
  ocorrenciasDoMes: (mes: Mes) => ['ocorrencias', mes] as const,
  dashboard: ['dashboard'] as const,
  resumo: (mes: Mes) => ['dashboard', 'resumo', mes] as const,
  evolucao: (ate: Mes) => ['dashboard', 'evolucao', ate] as const,
};

export const consultas = {
  me: () =>
    queryOptions({
      queryKey: chaves.me,
      queryFn: async ({ signal }) => exigir(await api.GET('/api/v1/me/', { signal })),
      staleTime: 5 * 60_000,
    }),

  /** Todas as contas (ativas e desativadas). */
  contas: () =>
    queryOptions({
      queryKey: chaves.contas,
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/contas/', {
            params: { query: { page_size: PAGINA_GRANDE } },
            signal,
          }),
        ).results,
    }),

  /** Todas as categorias (as desativadas também, para exibir transações antigas). */
  categorias: () =>
    queryOptions({
      queryKey: chaves.categorias,
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/categorias/', {
            params: { query: { page_size: PAGINA_GRANDE } },
            signal,
          }),
        ).results,
      staleTime: 5 * 60_000,
    }),

  transacoes: (filtros: FiltrosTransacoes) =>
    infiniteQueryOptions({
      queryKey: chaves.listaTransacoes(filtros),
      initialPageParam: 1,
      queryFn: async ({ pageParam, signal }) =>
        exigir(
          await api.GET('/api/v1/transacoes/', {
            params: {
              query: {
                mes: filtros.mes,
                busca: filtros.busca || undefined,
                conta: filtros.conta,
                categoria: filtros.categoria,
                sem_categoria: filtros.semCategoria || undefined,
                page: pageParam,
                page_size: PAGINA_TRANSACOES,
              },
            },
            signal,
          }),
        ),
      getNextPageParam: (ultima, _todas, pagina) => (ultima.next ? pagina + 1 : undefined),
    }),

  /** Quantas transações do mês estão sem categoria (o selo do filtro). */
  semCategoria: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.semCategoria(mes),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/transacoes/', {
            params: { query: { mes, sem_categoria: true, page_size: 1 } },
            signal,
          }),
        ).count,
    }),

  transacao: (id: string) =>
    queryOptions({
      queryKey: chaves.transacao(id),
      queryFn: async ({ signal }) =>
        exigir(await api.GET('/api/v1/transacoes/{id}/', { params: { path: { id } }, signal })),
    }),

  recorrencias: () =>
    queryOptions({
      queryKey: chaves.recorrencias,
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/recorrencias/', {
            params: { query: { page_size: PAGINA_GRANDE } },
            signal,
          }),
        ).results,
    }),

  ocorrencias: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.ocorrenciasDoMes(mes),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/ocorrencias/', {
            params: { query: { mes, page_size: PAGINA_GRANDE } },
            signal,
          }),
        ).results,
    }),

  resumo: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.resumo(mes),
      queryFn: async ({ signal }) =>
        exigir(await api.GET('/api/v1/dashboard/resumo/', { params: { query: { mes } }, signal })),
    }),

  evolucao: (ate: Mes) =>
    queryOptions({
      queryKey: chaves.evolucao(ate),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/dashboard/evolucao/', {
            params: { query: { ate, meses: 6 } },
            signal,
          }),
        ),
    }),
};

export const useMe = () => useQuery(consultas.me());
export const useContas = () => useQuery(consultas.contas());
export const useCategorias = () => useQuery(consultas.categorias());
export const useTransacoes = (filtros: FiltrosTransacoes) =>
  useInfiniteQuery(consultas.transacoes(filtros));
export const useRecorrencias = () => useQuery(consultas.recorrencias());
export const useOcorrencias = (mes: Mes) => useQuery(consultas.ocorrencias(mes));
