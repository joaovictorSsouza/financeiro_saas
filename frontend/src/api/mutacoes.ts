import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api, type Esquemas } from './cliente';
import { chaves, type Regra } from './consultas';
import { exigir } from './erros';
import type { MetaMutacao } from './sincronizacao';

/**
 * Mutações. Nenhuma invalida o cache por conta própria: o `MutationCache` global
 * (`lib/queryClient.ts` + `sincronizacao.ts`) invalida e refaz tudo depois de qualquer escrita
 * bem-sucedida, e a mutação só termina quando a tela já tem os dados novos (até 4 s).
 *
 * `meta` (opcional em todos os hooks): `erroTratado` quando a tela mostra o erro no
 * formulário (sem o aviso global, menos sem conexão); `esperar: false` num passo
 * intermediário.
 */

/** DELETE sem corpo de resposta (204). */
function semCorpo(resultado: { error?: unknown; response: Response }): void {
  exigir({ data: undefined, error: resultado.error, response: resultado.response });
}

// ---------------------------------------------------------------- contas

export function useCriarConta(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['ContaFinanceiraRequest']) =>
      exigir(await api.POST('/api/v1/contas/', { body: dados })),
  });
}

export function useEditarConta(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({
      id,
      ...dados
    }: Esquemas['PatchedContaFinanceiraRequest'] & { id: string }) =>
      exigir(await api.PATCH('/api/v1/contas/{id}/', { params: { path: { id } }, body: dados })),
  });
}

/** "Ajustar saldo": o saldo real de hoje vira a âncora (início de hoje) e vai ao histórico. */
export function useAjustarSaldo(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, saldo_centavos }: { id: string; saldo_centavos: number }) =>
      exigir(
        await api.POST('/api/v1/contas/{id}/ajustar-saldo/', {
          params: { path: { id } },
          body: { saldo_centavos },
        }),
      ),
  });
}

// ---------------------------------------------------------------- transações

export function useCriarTransacao(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['TransacaoRequest']) =>
      exigir(await api.POST('/api/v1/transacoes/', { body: dados })),
  });
}

export function useEditarTransacao(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedTransacaoRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/transacoes/{id}/', { params: { path: { id } }, body: dados }),
      ),
  });
}

export function useApagarTransacao(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (id: string) => {
      semCorpo(await api.DELETE('/api/v1/transacoes/{id}/', { params: { path: { id } } }));
    },
  });
}

/** Transferência entre contas próprias (ex.: pagar a fatura: o destino é o cartão). */
export function useTransferir(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['TransferenciaRequest']) =>
      exigir(await api.POST('/api/v1/transferencias/', { body: dados })),
  });
}

// ---------------------------------------------------------------- categorias

export function useCriarCategoria(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['CategoriaRequest']) =>
      exigir(await api.POST('/api/v1/categorias/', { body: dados })),
  });
}

export function useEditarCategoria(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedCategoriaRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/categorias/{id}/', { params: { path: { id } }, body: dados }),
      ),
  });
}

/** Categoria em uso dá 409 com a mensagem do backend: desative em vez de apagar. */
export function useApagarCategoria(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/categorias/{id}/', { params: { path: { id } } })),
  });
}

// ---------------------------------------------------------------- regras

export function useCriarRegra(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['RegraCategoriaRequest']) =>
      exigir(await api.POST('/api/v1/regras/', { body: dados })),
  });
}

export function useEditarRegra(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({
      id,
      ...dados
    }: Esquemas['PatchedRegraCategoriaRequest'] & { id: string }) =>
      exigir(await api.PATCH('/api/v1/regras/{id}/', { params: { path: { id } }, body: dados })),
  });
}

export function useApagarRegra(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/regras/{id}/', { params: { path: { id } } })),
  });
}

/** Nova ordem (a primeira vale primeiro). Mostra a ordem nova na hora e volta se falhar. */
export function useReordenarRegras(meta?: MetaMutacao) {
  const cliente = useQueryClient();
  return useMutation({
    meta,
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
  });
}

/** Reaplica as regras nas transações existentes (nunca nas de categoria manual). */
export function useAplicarRegras(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async () => exigir(await api.POST('/api/v1/regras/aplicar/')),
  });
}

// ---------------------------------------------------------------- orçamentos

export function useCriarOrcamento(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['OrcamentoRequest']) =>
      exigir(await api.POST('/api/v1/orcamentos/', { body: dados })),
  });
}

export function useEditarOrcamento(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedOrcamentoRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/orcamentos/{id}/', { params: { path: { id } }, body: dados }),
      ),
  });
}

export function useApagarOrcamento(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (id: string) =>
      semCorpo(await api.DELETE('/api/v1/orcamentos/{id}/', { params: { path: { id } } })),
  });
}

// ---------------------------------------------------------------- recorrências

export function useCriarRecorrencia(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (dados: Esquemas['RecorrenciaRequest']) =>
      exigir(await api.POST('/api/v1/recorrencias/', { body: dados })),
  });
}

export function useEditarRecorrencia(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, ...dados }: Esquemas['PatchedRecorrenciaRequest'] & { id: string }) =>
      exigir(
        await api.PATCH('/api/v1/recorrencias/{id}/', { params: { path: { id } }, body: dados }),
      ),
  });
}

// ---------------------------------------------------------------- ocorrências

export function useMarcarPaga(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async ({ id, ...dados }: Esquemas['MarcarPagaRequest'] & { id: string }) =>
      exigir(
        await api.POST('/api/v1/ocorrencias/{id}/marcar-paga/', {
          params: { path: { id } },
          body: dados,
        }),
      ),
  });
}

export function useDesmarcar(meta?: MetaMutacao) {
  return useMutation({
    meta,
    mutationFn: async (id: string) =>
      exigir(await api.POST('/api/v1/ocorrencias/{id}/desmarcar/', { params: { path: { id } } })),
  });
}
