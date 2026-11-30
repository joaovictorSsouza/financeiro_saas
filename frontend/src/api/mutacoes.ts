import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { mesDaData } from '@/lib/mes';

import { api, type Esquemas } from './cliente';
import { chaves, type Regra } from './consultas';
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
  invalidar(c, chaves.recorrencias, chaves.ocorrencias, chaves.dashboard, chaves.orcamentos);

/** Nome, cor e ícone aparecem no dashboard e nos orçamentos; desativar muda os seletores. */
const aposCategoria = (c: QueryClient) =>
  invalidar(c, chaves.categorias, chaves.dashboard, chaves.orcamentos, chaves.regras);

/** DELETE sem corpo de resposta (204). */
function semCorpo(resultado: { error?: unknown; response: Response }): void {
  exigir({ data: undefined, error: resultado.error, response: resultado.response });
}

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
      semCorpo(await api.DELETE('/api/v1/transacoes/{id}/', { params: { path: { id } } }));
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

// ---------------------------------------------------------------- categorias

export function useCriarCategoria() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['CategoriaRequest']) =>
      exigir(await api.POST('/api/v1/categorias/', { body: dados })),
    onSuccess: () => aposCategoria(cliente),
  });
}

export function useEditarCategoria() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedCategoriaRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/categorias/{id}/', { params: { path: { id } }, body: dados }),
      ),
    onSuccess: () => aposCategoria(cliente),
  });
}

/** Categoria em uso dá 409 com a mensagem do backend: desative em vez de apagar. */
export function useApagarCategoria() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/categorias/{id}/', { params: { path: { id } } })),
    onSuccess: () => aposCategoria(cliente),
  });
}

// ---------------------------------------------------------------- regras

export function useCriarRegra() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['RegraCategoriaRequest']) =>
      exigir(await api.POST('/api/v1/regras/', { body: dados })),
    onSuccess: () => invalidar(cliente, chaves.regras),
  });
}

export function useEditarRegra() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...dados
    }: Esquemas['PatchedRegraCategoriaRequest'] & { id: string }) =>
      exigir(await api.PATCH('/api/v1/regras/{id}/', { params: { path: { id } }, body: dados })),
    onSuccess: () => invalidar(cliente, chaves.regras),
  });
}

export function useApagarRegra() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/regras/{id}/', { params: { path: { id } } })),
    onSuccess: () => invalidar(cliente, chaves.regras),
  });
}

/** Nova ordem (a primeira vale primeiro). Mostra a ordem nova na hora e volta se falhar. */
export function useReordenarRegras() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (regras: Regra[]) =>
      semCorpo(
        await api.POST('/api/v1/regras/reordenar/', { body: { ids: regras.map((r) => r.id) } }),
      ),
    onMutate: async (regras) => {
      await cliente.cancelQueries({ queryKey: chaves.listaRegras });
      const anterior = cliente.getQueryData<Regra[]>(chaves.listaRegras);
      cliente.setQueryData(chaves.listaRegras, regras);
      return { anterior };
    },
    onError: (_erro, _regras, contexto) => {
      if (contexto?.anterior) cliente.setQueryData(chaves.listaRegras, contexto.anterior);
    },
    onSettled: () => invalidar(cliente, chaves.regras),
  });
}

/** Reaplica as regras nas transações existentes (nunca nas de categoria manual). */
export function useAplicarRegras() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async () => exigir(await api.POST('/api/v1/regras/aplicar/')),
    onSuccess: () =>
      invalidar(cliente, chaves.transacoes, chaves.dashboard, chaves.orcamentos, chaves.regras),
  });
}

// ---------------------------------------------------------------- orçamentos

const aposOrcamento = (c: QueryClient) => invalidar(c, chaves.orcamentos, ['dashboard', 'resumo']);

export function useCriarOrcamento() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (dados: Esquemas['OrcamentoRequest']) =>
      exigir(await api.POST('/api/v1/orcamentos/', { body: dados })),
    onSuccess: () => aposOrcamento(cliente),
  });
}

export function useEditarOrcamento() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedOrcamentoRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/orcamentos/{id}/', { params: { path: { id } }, body: dados }),
      ),
    onSuccess: () => aposOrcamento(cliente),
  });
}

export function useApagarOrcamento() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/orcamentos/{id}/', { params: { path: { id } } })),
    onSuccess: () => aposOrcamento(cliente),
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
