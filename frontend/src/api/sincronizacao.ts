import { CancelledError, type QueryClient } from '@tanstack/react-query';

import { ehErroDeRede, mensagemAmigavel } from './erros';

/**
 * Sincronização depois das escritas: um ponto central (o `MutationCache` de
 * `lib/queryClient.ts`) em vez de cada mutação lembrar o que invalidar.
 *
 * Toda escrita bem-sucedida invalida **todas** as consultas, refaz na hora as que estão na
 * tela e as do mês aberto (as do prefetch das abas, registradas por `Sincronizacao`), e o
 * formulário só fecha quando elas voltam (no máximo `LIMITE_ESPERA_MS`; depois disso o
 * refetch continua em segundo plano, com o indicador de sincronização visível).
 */

/** Opções por mutação (`useMutation({ meta })`). */
export type MetaMutacao = {
  /** `false`: não invalida nada (ex.: login e logout, se um dia virarem mutações). */
  invalidar?: boolean;
  /** `false`: invalida e refaz, mas não segura a mutação esperando os dados novos (um
   * passo intermediário, como o lançamento antes de marcar a conta como paga). */
  esperar?: boolean;
  /** A tela já mostra o erro (no formulário): sem o aviso global, menos sem conexão. */
  erroTratado?: boolean;
};

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: MetaMutacao;
  }
}

/** Para formulários que mostram o próprio erro. */
export const ERRO_NO_FORMULARIO: MetaMutacao = { erroTratado: true };

export const LIMITE_ESPERA_MS = 4000;

type Extra = (cliente: QueryClient) => Promise<unknown>;

let atualizacaoExtra: Extra | null = null;
let avisarFalha: ((mensagem: string) => void) | null = null;

/** O que mais refazer depois de uma escrita (as consultas do mês aberto, mesmo fora da
 * tela). Devolve a função que desfaz o registro. */
export function definirAtualizacaoExtra(extra: Extra): () => void {
  atualizacaoExtra = extra;
  return () => {
    if (atualizacaoExtra === extra) atualizacaoExtra = null;
  };
}

/** Quem mostra o aviso de falha ao gravar. Devolve a função que desfaz o registro. */
export function definirAvisoDeFalha(avisar: (mensagem: string) => void): () => void {
  avisarFalha = avisar;
  return () => {
    if (avisarFalha === avisar) avisarFalha = null;
  };
}

/**
 * Invalida e refaz tudo o que importa agora.
 *
 * 1. Uma busca fora da tela que já estava em andamento (o prefetch das abas, ao abrir o app
 *    ou trocar de mês) pode trazer dados de antes da gravação e, ao terminar, apagaria a
 *    marca de "velha" da invalidação: com o `staleTime`, o dado errado ficaria 60 s na
 *    tela. Por isso ela é cancelada (sem reverter o estado) e refeita.
 *    As da tela não precisam disso: o `invalidateQueries` já cancela e refaz.
 * 2. `invalidateQueries()` marca tudo como velho e refaz o que está na tela.
 * 3. O extra refaz as consultas do mês aberto (Início, Transações, Contas do mês, Análises).
 */
export async function atualizarTudo(cliente: QueryClient): Promise<void> {
  const filtro = { type: 'inactive', fetchStatus: 'fetching' } as const;
  const emAndamento = new Set(cliente.getQueryCache().findAll(filtro));
  await cliente.cancelQueries(filtro, { revert: false });
  for (const query of emAndamento) {
    // Sem reverter, o cancelamento vira um erro: quem tinha dados volta a mostrá-los
    // (continua marcada como velha e é refeita logo abaixo).
    if (query.state.data !== undefined && query.state.error instanceof CancelledError) {
      query.setState({ status: 'success', error: null, isInvalidated: true });
    }
  }
  await Promise.all([
    cliente.invalidateQueries(),
    emAndamento.size > 0
      ? cliente.refetchQueries({ type: 'inactive', predicate: (q) => emAndamento.has(q) })
      : null,
    atualizacaoExtra?.(cliente).catch(() => undefined),
  ]);
}

/** Espera a promessa, mas no máximo `ms`. */
export function esperarNoMaximo(promessa: Promise<unknown>, ms: number): Promise<void> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<void>((resolver) => {
    temporizador = setTimeout(resolver, ms);
  });
  return Promise.race([promessa.then(() => undefined), limite]).finally(() => {
    clearTimeout(temporizador);
  });
}

/** Depois de qualquer escrita bem-sucedida. */
export async function aposGravar(cliente: QueryClient, meta: MetaMutacao | undefined) {
  if (meta?.invalidar === false) return;
  const atualizacao = atualizarTudo(cliente);
  if (meta?.esperar === false) return;
  await esperarNoMaximo(atualizacao, LIMITE_ESPERA_MS);
}

/** Mensagem do aviso de falha ao gravar, ou `null` se a tela já mostra o erro. Sem conexão
 * o aviso sempre aparece. */
export function mensagemDeFalha(erro: unknown, meta: MetaMutacao | undefined): string | null {
  if (ehErroDeRede(erro)) return 'Sem conexão: nada foi salvo. Confira a internet e tente de novo.';
  if (meta?.erroTratado) return null;
  return `Não foi salvo. ${mensagemAmigavel(erro)}`;
}

/** Depois de qualquer escrita com erro. */
export function aoFalharGravacao(erro: unknown, meta: MetaMutacao | undefined): void {
  const mensagem = mensagemDeFalha(erro, meta);
  if (mensagem) avisarFalha?.(mensagem);
}
