import {
  infiniteQueryOptions,
  keepPreviousData,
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
export type FimDoMes = Esquemas['FimDoMes'];
export type DetalhamentoFimDoMes = Esquemas['DetalhamentoFimDoMes'];
export type Posicao = Esquemas['Posicao'];
export type Fatura = Esquemas['Fatura'];
export type Regra = Esquemas['RegraCategoria'];
export type OrcamentoDoMes = Esquemas['OrcamentoResumo'];
export type PreviaRegra = Esquemas['PreviaRegraRequest'];
export type Analises = Esquemas['Analises'];
export type PeriodoAnalise = Analises['periodo'];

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

/** Os filtros com que a aba Transações abre (sem busca nem filtro): o prefetch usa a mesma
 * chave. */
export function filtrosPadrao(mes: Mes): FiltrosTransacoes {
  return { mes, busca: '', conta: undefined, categoria: undefined, semCategoria: false };
}

/**
 * Consultas por mês usam `placeholderData: keepPreviousData`: ao trocar de mês, a tela
 * continua com os dados do mês anterior (esmaecidos, via `isPlaceholderData`) até os novos
 * chegarem, em vez de piscar o esqueleto.
 */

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
  fimDoMes: (mes: Mes) => ['dashboard', 'fim-do-mes', mes] as const,
  /** Fica sob "contas": muda junto com o saldo do cartão. */
  fatura: (conta: string) => ['contas', conta, 'fatura'] as const,
  evolucao: (ate: Mes) => ['dashboard', 'evolucao', ate] as const,
  regras: ['regras'] as const,
  listaRegras: ['regras', 'lista'] as const,
  previaRegra: (previa: PreviaRegra) => ['regras', 'previa', previa] as const,
  /** Orçamentos com o gasto realizado e o previsto (mudam com as transações do mês). */
  orcamentos: ['orcamentos'] as const,
  orcamentosDoMes: (mes: Mes) => ['orcamentos', mes] as const,
  /** Sob "dashboard": muda com as transações e as categorias, como o resumo. */
  analises: (periodo: PeriodoAnalise, ate: Mes) => ['dashboard', 'analises', periodo, ate] as const,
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
      placeholderData: keepPreviousData,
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
      placeholderData: keepPreviousData,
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
      placeholderData: keepPreviousData,
    }),

  resumo: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.resumo(mes),
      queryFn: async ({ signal }) =>
        exigir(await api.GET('/api/v1/dashboard/resumo/', { params: { query: { mes } }, signal })),
      placeholderData: keepPreviousData,
    }),

  /** O que entrou no cálculo do fim do mês (abre ao tocar no card). */
  fimDoMes: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.fimDoMes(mes),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/dashboard/fim-do-mes/', { params: { query: { mes } }, signal }),
        ),
    }),

  /** A próxima fatura do cartão (null se não há). */
  fatura: (conta: string) =>
    queryOptions({
      queryKey: chaves.fatura(conta),
      queryFn: async ({ signal }) => {
        const resposta = await api.GET('/api/v1/contas/{id}/fatura/', {
          params: { path: { id: conta } },
          signal,
        });
        if (resposta.response.status === 204) return null;
        return exigir(resposta);
      },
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
      placeholderData: keepPreviousData,
    }),

  /** Regras na ordem em que valem (maior prioridade primeiro). */
  regras: () =>
    queryOptions({
      queryKey: chaves.listaRegras,
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/regras/', {
            params: { query: { page_size: PAGINA_GRANDE } },
            signal,
          }),
        ).results,
    }),

  /** Quantas transações existentes a regra pegaria (não grava nada). */
  previaRegra: (previa: PreviaRegra) =>
    queryOptions({
      queryKey: chaves.previaRegra(previa),
      queryFn: async ({ signal }) =>
        exigir(await api.POST('/api/v1/regras/previa/', { body: previa, signal })),
      staleTime: 30_000,
      placeholderData: keepPreviousData,
    }),

  analises: (periodo: PeriodoAnalise, ate: Mes) =>
    queryOptions({
      queryKey: chaves.analises(periodo, ate),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/dashboard/analises/', {
            params: { query: { periodo, ate } },
            signal,
          }),
        ),
      placeholderData: keepPreviousData,
    }),

  orcamentos: (mes: Mes) =>
    queryOptions({
      queryKey: chaves.orcamentosDoMes(mes),
      queryFn: async ({ signal }) =>
        exigir(
          await api.GET('/api/v1/dashboard/orcamentos/', { params: { query: { mes } }, signal }),
        ),
      placeholderData: keepPreviousData,
    }),
};

export const useMe = () => useQuery(consultas.me());
export const useContas = () => useQuery(consultas.contas());
export const useCategorias = () => useQuery(consultas.categorias());
export const useTransacoes = (filtros: FiltrosTransacoes) =>
  useInfiniteQuery(consultas.transacoes(filtros));
export const useRecorrencias = () => useQuery(consultas.recorrencias());
export const useOcorrencias = (mes: Mes) => useQuery(consultas.ocorrencias(mes));
export const useRegras = () => useQuery(consultas.regras());
export const useOrcamentos = (mes: Mes) => useQuery(consultas.orcamentos(mes));
export const useAnalises = (periodo: PeriodoAnalise, ate: Mes) =>
  useQuery(consultas.analises(periodo, ate));
