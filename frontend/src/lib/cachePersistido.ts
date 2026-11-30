import { dehydrate, hydrate, type DehydratedState, type QueryClient } from '@tanstack/react-query';

/**
 * Cópia pequena do cache do TanStack Query no localStorage, para a abertura do app (o
 * iPhone costuma encerrar o PWA em segundo plano) mostrar na hora os últimos dados
 * enquanto busca os novos.
 *
 * - Só consultas de leitura bem-sucedidas dos grupos abaixo; nada de mutações.
 * - Vale por 24 h e é descartada se a versão do formato mudar.
 * - Apagada no login, no registro e no logout (`ProvedorAuth`). Só é gravada com sessão.
 * - Os dados restaurados chegam "velhos" (mais de 60 s): as telas mostram e buscam de novo.
 *
 * Risco aceito, igual ao do refresh no localStorage: um XSS leria estes dados.
 */

const CHAVE = 'financeiro.cache';
/** Mude quando o formato das respostas mudar de um jeito incompatível. */
const VERSAO = 2; // 2: gastos e orçamentos com realizado e previsto (fix/gastos-previstos).
export const IDADE_MAXIMA_MS = 24 * 60 * 60 * 1000;
const ESPERA_GRAVACAO_MS = 1000;
const GRUPOS = new Set([
  'me',
  'contas',
  'categorias',
  'recorrencias',
  'transacoes',
  'ocorrencias',
  'dashboard',
]);

type Salvo = { versao: number; salvoEm: number; estado: DehydratedState };

let temporizador: ReturnType<typeof setTimeout> | undefined;

function ler(): Salvo | null {
  try {
    const texto = localStorage.getItem(CHAVE);
    return texto ? (JSON.parse(texto) as Salvo) : null;
  } catch {
    return null;
  }
}

/** Põe no cliente o que estava salvo (se for recente e do formato atual). */
export function restaurarCache(cliente: QueryClient, agora: number = Date.now()): boolean {
  const salvo = ler();
  if (!salvo || salvo.versao !== VERSAO || agora - salvo.salvoEm > IDADE_MAXIMA_MS) {
    apagarCachePersistido();
    return false;
  }
  hydrate(cliente, salvo.estado);
  return true;
}

export function gravarCacheAgora(cliente: QueryClient, temSessao: () => boolean): void {
  clearTimeout(temporizador);
  temporizador = undefined;
  if (!temSessao()) return;
  const estado = dehydrate(cliente, {
    shouldDehydrateQuery: (q) =>
      q.state.status === 'success' &&
      typeof q.queryKey[0] === 'string' &&
      GRUPOS.has(q.queryKey[0]),
    shouldDehydrateMutation: () => false,
  });
  try {
    const salvo: Salvo = { versao: VERSAO, salvoEm: Date.now(), estado };
    localStorage.setItem(CHAVE, JSON.stringify(salvo));
  } catch {
    // Sem espaço ou localStorage indisponível: o app funciona sem a cópia.
  }
}

/** Grava (com uma pequena espera) a cada consulta atualizada e logo ao ir para segundo
 * plano. Devolve a função que desliga. */
export function persistirCache(cliente: QueryClient, temSessao: () => boolean): () => void {
  const cancelarCache = cliente.getQueryCache().subscribe((evento) => {
    if (evento.type !== 'updated' || evento.action.type !== 'success') return;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => gravarCacheAgora(cliente, temSessao), ESPERA_GRAVACAO_MS);
  });
  const aoSair = () => {
    if (document.visibilityState === 'hidden' && temporizador) gravarCacheAgora(cliente, temSessao);
  };
  document.addEventListener('visibilitychange', aoSair);
  return () => {
    cancelarCache();
    document.removeEventListener('visibilitychange', aoSair);
  };
}

export function apagarCachePersistido(): void {
  clearTimeout(temporizador);
  temporizador = undefined;
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    // nada a apagar
  }
}
