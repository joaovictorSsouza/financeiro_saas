/**
 * Sessão JWT do app.
 *
 * - O access token (15 min) fica só em memória.
 * - O refresh token (7 dias, com rotação e blacklist no backend) fica no localStorage nesta
 *   fase. Risco: um XSS conseguiria lê-lo. Melhoria futura (ver CLAUDE.md): mover o refresh
 *   para um cookie HttpOnly; Secure; SameSite=Strict, possível porque app e API estão na
 *   mesma origem.
 *
 * Como o backend rotaciona o refresh e põe o antigo na blacklist, duas renovações ao mesmo
 * tempo derrubariam a sessão (a segunda usaria um refresh já invalidado). Por isso a
 * renovação é única: uma promessa compartilhada dentro da aba e `navigator.locks` entre as
 * abas. Dentro da trava, o refresh é sempre relido do localStorage: se outra aba acabou de
 * renovar, usamos o refresh novo que ela gravou.
 */

export const CHAVE_REFRESH = 'financeiro.refresh';
const NOME_TRAVA = 'financeiro.renovar-sessao';
const ROTA_REFRESH = '/api/v1/auth/refresh/';
const PREFIXO_AUTH = '/api/v1/auth/';

export type Tokens = { access: string; refresh: string };

let accessAtual: string | null = null;
let renovacaoEmAndamento: Promise<string | null> | null = null;
const ouvintesDeExpiracao = new Set<() => void>();

function origem(): string {
  return window.location.origin;
}

export function lerRefresh(): string | null {
  try {
    return localStorage.getItem(CHAVE_REFRESH);
  } catch {
    return null;
  }
}

export function temSessao(): boolean {
  return lerRefresh() !== null;
}

export function lerAccess(): string | null {
  return accessAtual;
}

export function definirTokens(tokens: Tokens): void {
  accessAtual = tokens.access;
  localStorage.setItem(CHAVE_REFRESH, tokens.refresh);
}

/** Esquece os tokens (logout local). */
export function limparSessao(): void {
  accessAtual = null;
  try {
    localStorage.removeItem(CHAVE_REFRESH);
  } catch {
    // localStorage indisponível: não há o que limpar.
  }
}

/** Avisa quando a sessão expira de vez (refresh recusado pelo backend). */
export function aoExpirarSessao(ouvinte: () => void): () => void {
  ouvintesDeExpiracao.add(ouvinte);
  return () => ouvintesDeExpiracao.delete(ouvinte);
}

function expirarSessao(): void {
  limparSessao();
  for (const ouvinte of ouvintesDeExpiracao) ouvinte();
}

async function comTrava<T>(tarefa: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request(NOME_TRAVA, tarefa);
  }
  return tarefa();
}

/**
 * Renova o access token. Devolve o access novo, ou `null` se não há sessão ou o backend
 * recusou o refresh (aí a sessão é encerrada). Erros de rede e 5xx são relançados sem
 * encerrar a sessão: offline, o usuário continua logado.
 */
export function renovarAccess(): Promise<string | null> {
  renovacaoEmAndamento ??= comTrava(async () => {
    const refresh = lerRefresh();
    if (!refresh) {
      accessAtual = null;
      return null;
    }
    const resposta = await fetch(new URL(ROTA_REFRESH, origem()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh }),
    });
    if (resposta.ok) {
      const dados = (await resposta.json()) as { access: string; refresh?: string };
      definirTokens({ access: dados.access, refresh: dados.refresh ?? refresh });
      return dados.access;
    }
    if (resposta.status === 400 || resposta.status === 401) {
      expirarSessao();
      return null;
    }
    throw new Error(`Não foi possível renovar a sessão (HTTP ${resposta.status}).`);
  }).finally(() => {
    renovacaoEmAndamento = null;
  });
  return renovacaoEmAndamento;
}

function comToken(requisicao: Request, token: string | null): Request {
  if (!token) return requisicao;
  const cabecalhos = new Headers(requisicao.headers);
  cabecalhos.set('Authorization', `Bearer ${token}`);
  return new Request(requisicao, { headers: cabecalhos });
}

/**
 * `fetch` usado pelo cliente da API: põe o Bearer e, num 401, renova uma única vez e repete
 * a requisição. Rotas de autenticação (login, registro, refresh) passam direto.
 */
export async function fetchAutenticado(requisicao: Request): Promise<Response> {
  if (
    new URL(requisicao.url).pathname.startsWith(PREFIXO_AUTH) &&
    !requisicao.url.includes('/logout/')
  ) {
    return fetch(requisicao);
  }

  const reserva = requisicao.clone();
  let token = accessAtual;
  if (!token && temSessao()) token = await renovarAccess();

  const resposta = await fetch(comToken(requisicao, token));
  if (resposta.status !== 401 || !temSessao()) return resposta;

  // Outra requisição já renovou enquanto esta estava no ar: só repete com o token novo.
  const novo = accessAtual && accessAtual !== token ? accessAtual : await renovarAccess();
  if (!novo) return resposta;
  return fetch(comToken(reserva, novo));
}

/** Só para testes: volta o módulo ao estado inicial. */
export function reiniciarSessaoParaTestes(): void {
  accessAtual = null;
  renovacaoEmAndamento = null;
  ouvintesDeExpiracao.clear();
}
