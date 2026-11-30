import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { mesDaData } from '@/lib/mes';

import { api, type Esquemas } from './cliente';
import { chaves } from './consultas';
import { exigir } from './erros';
import { dataNoCache, invalidarAposOcorrencia, invalidarAposTransacao } from './invalidacao';

/**
 * Mutações e o que cada uma invalida. Uma transação mexe no saldo da conta (contas), nas
 * somas (dashboard) e pode quitar uma ocorrência (casamento), mas só dos meses envolvidos:
 * veja `invalidacao.ts`.
 */
function invalidar(cliente: QueryClient, ...grupos: (readonly string[])[]) {
  return Promise.all(grupos.map((queryKey) => cliente.invalidateQueries({ queryKey })));
}

const aposRecorrencia = (c: QueryClient) =>
  invalidar(c, chaves.recorrencias, chaves.ocorrencias, chaves.dashboard);

// ---------------------------------------------------------------- contas

export function useCriarConta() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['ContaFinanceiraRequest']) =>
      exigir(await api.POST('/api/v1/contas/', { body: dados })),
    onSuccess: () => invalidar(cliente, chaves.contas, chaves.dashboard),
  });
}

export function useEditarConta() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...dados
    }: Esquemas['PatchedContaFinanceiraRequest'] & { id: string }) =>
      exigir(await api.PATCH('/api/v1/contas/{id}/', { params: { path: { id } }, body: dados })),
    onSuccess: () => invalidar(cliente, chaves.contas, chaves.dashboard),
  });
}

// ---------------------------------------------------------------- transações

export function useCriarTransacao() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['TransacaoRequest']) =>
      exigir(await api.POST('/api/v1/transacoes/', { body: dados })),
    onSuccess: (criada) => invalidarAposTransacao(cliente, [criada.data], criada.id),
  });
}

export function useEditarTransacao() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedTransacaoRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/transacoes/{id}/', { params: { path: { id } }, body: dados }),
      ),
    // A data anterior vem do cache, antes de a resposta mudar o mês.
    onMutate: ({ id }) => ({ dataAnterior: dataNoCache(cliente, id) }),
    onSuccess: (editada, _vars, contexto) =>
      invalidarAposTransacao(
        cliente,
        contexto.dataAnterior ? [contexto.dataAnterior, editada.data] : [],
        editada.id,
      ),
  });
}

export function useApagarTransacao() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, response } = await api.DELETE('/api/v1/transacoes/{id}/', {
        params: { path: { id } },
      });
      exigir({ data: undefined, error, response });
    },
    onMutate: (id) => ({ data: dataNoCache(cliente, id) }),
    onSuccess: (_r, id, contexto) =>
      invalidarAposTransacao(cliente, contexto.data ? [contexto.data] : [], id),
  });
}

/** Transferência entre contas próprias (ex.: pagar a fatura: o destino é o cartão). */
export function useTransferir() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['TransferenciaRequest']) =>
      exigir(await api.POST('/api/v1/transferencias/', { body: dados })),
    onSuccess: (criada) => invalidarAposTransacao(cliente, [criada.saida.data]),
  });
}

export function useCriarRegra() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['RegraCategoriaRequest']) =>
      exigir(await api.POST('/api/v1/regras/', { body: dados })),
    onSuccess: () => invalidar(cliente, ['regras']),
  });
}

// ---------------------------------------------------------------- recorrências

export function useCriarRecorrencia() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['RecorrenciaRequest']) =>
      exigir(await api.POST('/api/v1/recorrencias/', { body: dados })),
    onSuccess: () => aposRecorrencia(cliente),
  });
}

export function useEditarRecorrencia() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedRecorrenciaRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/recorrencias/{id}/', { params: { path: { id } }, body: dados }),
      ),
    onSuccess: () => aposRecorrencia(cliente),
  });
}

// ---------------------------------------------------------------- ocorrências

export function useMarcarPaga() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['MarcarPagaRequest'] & { id: string }) =>
      exigir(
        await api.POST('/api/v1/ocorrencias/{id}/marcar-paga/', {
          params: { path: { id } },
          body: dados,
        }),
      ),
    onSuccess: (o) => invalidarAposOcorrencia(cliente, mesDaData(o.mes_referencia)),
  });
}

export function useDesmarcar() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      exigir(await api.POST('/api/v1/ocorrencias/{id}/desmarcar/', { params: { path: { id } } })),
    onSuccess: (o) => invalidarAposOcorrencia(cliente, mesDaData(o.mes_referencia)),
  });
}
