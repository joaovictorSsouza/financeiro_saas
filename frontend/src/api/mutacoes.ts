import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { api, type Esquemas } from './cliente';
import { chaves } from './consultas';
import { exigir } from './erros';

/**
 * Mutações e o que cada uma invalida. Uma transação mexe no saldo da conta (contas), nas
 * somas (dashboard) e pode quitar uma ocorrência (casamento): por isso invalida tudo isso.
 */
function invalidar(cliente: QueryClient, ...grupos: (readonly string[])[]) {
  return Promise.all(grupos.map((queryKey) => cliente.invalidateQueries({ queryKey })));
}

const aposTransacao = (c: QueryClient) =>
  invalidar(c, chaves.transacoes, chaves.contas, chaves.dashboard, chaves.ocorrencias);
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
    onSuccess: () => aposTransacao(cliente),
  });
}

export function useEditarTransacao() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedTransacaoRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/transacoes/{id}/', { params: { path: { id } }, body: dados }),
      ),
    onSuccess: () => aposTransacao(cliente),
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
    onSuccess: () => aposTransacao(cliente),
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
    onSuccess: () => invalidar(cliente, chaves.ocorrencias, chaves.dashboard),
  });
}

export function useDesmarcar() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      exigir(await api.POST('/api/v1/ocorrencias/{id}/desmarcar/', { params: { path: { id } } })),
    onSuccess: () => invalidar(cliente, chaves.ocorrencias, chaves.dashboard),
  });
}
