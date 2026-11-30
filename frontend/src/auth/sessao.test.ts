import {
  CHAVE_REFRESH,
  aoExpirarSessao,
  definirTokens,
  fetchAutenticado,
  lerAccess,
  lerRefresh,
  reiniciarSessaoParaTestes,
  renovarAccess,
} from './sessao';

type Rota = (requisicao: Request) => Response | Promise<Response>;

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Simula o backend. `rotaRefresh` responde ao /auth/refresh/; `rotaApi` ao resto. */
function simularBackend(rotaApi: Rota, rotaRefresh?: Rota) {
  const chamadas: Request[] = [];
  const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const requisicao = new Request(entrada, init);
    chamadas.push(requisicao);
    if (new URL(requisicao.url).pathname === '/api/v1/auth/refresh/') {
      if (!rotaRefresh) throw new Error('refresh inesperado');
      return rotaRefresh(requisicao);
    }
    return rotaApi(requisicao);
  });
  vi.stubGlobal('fetch', fetchFalso);
  const refreshes = () =>
    chamadas.filter((r) => new URL(r.url).pathname === '/api/v1/auth/refresh/');
  return { chamadas, refreshes };
}

const url = (caminho: string) => new Request(new URL(caminho, window.location.origin));

/** API que só aceita o Bearer `valido`. */
const apiQueAceita =
  (...validos: string[]): Rota =>
  (r) =>
    validos.some((v) => r.headers.get('Authorization') === `Bearer ${v}`)
      ? json({ ok: true })
      : json({ detail: 'Token inválido' }, 401);

beforeEach(() => {
  reiniciarSessaoParaTestes();
  vi.unstubAllGlobals();
});

describe('fetchAutenticado', () => {
  it('envia o access no header Authorization', async () => {
    definirTokens({ access: 'a1', refresh: 'r1' });
    const { chamadas } = simularBackend(apiQueAceita('a1'));

    const resposta = await fetchAutenticado(url('/api/v1/me/'));

    expect(resposta.status).toBe(200);
    expect(chamadas[0]!.headers.get('Authorization')).toBe('Bearer a1');
  });

  it('com access vencido, renova uma vez e repete a requisição', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    const { refreshes } = simularBackend(apiQueAceita('a2'), async (r) => {
      expect(await r.json()).toEqual({ refresh: 'r1' });
      return json({ access: 'a2', refresh: 'r2' });
    });

    const resposta = await fetchAutenticado(url('/api/v1/me/'));

    expect(resposta.status).toBe(200);
    expect(refreshes()).toHaveLength(1);
    expect(lerAccess()).toBe('a2');
    expect(lerRefresh()).toBe('r2'); // rotação gravada
  });

  it('repete requisições com corpo (POST) depois de renovar', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    const corpos: unknown[] = [];
    simularBackend(
      async (r) => {
        corpos.push(await r.json());
        return apiQueAceita('a2')(r);
      },
      () => json({ access: 'a2', refresh: 'r2' }),
    );

    const requisicao = new Request(new URL('/api/v1/transacoes/', window.location.origin), {
      method: 'POST',
      body: JSON.stringify({ valor_centavos: 3250 }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resposta = await fetchAutenticado(requisicao);

    expect(resposta.status).toBe(200);
    expect(corpos).toEqual([{ valor_centavos: 3250 }, { valor_centavos: 3250 }]);
  });

  it('várias requisições com 401 ao mesmo tempo fazem uma única renovação', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    let usados = 0;
    const { refreshes } = simularBackend(apiQueAceita('a2'), async () => {
      usados += 1;
      // Rotação + blacklist: um segundo uso do mesmo refresh seria recusado.
      if (usados > 1) return json({ detail: 'Token na blacklist' }, 401);
      await new Promise((resolver) => setTimeout(resolver, 10));
      return json({ access: 'a2', refresh: 'r2' });
    });

    const respostas = await Promise.all([
      fetchAutenticado(url('/api/v1/me/')),
      fetchAutenticado(url('/api/v1/contas/')),
      fetchAutenticado(url('/api/v1/transacoes/')),
    ]);

    expect(respostas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(refreshes()).toHaveLength(1);
    expect(lerRefresh()).toBe('r2');
  });

  it('sem access em memória (app recém-aberto), renova antes da primeira requisição', async () => {
    localStorage.setItem(CHAVE_REFRESH, 'r1');
    const { chamadas } = simularBackend(apiQueAceita('a2'), () =>
      json({ access: 'a2', refresh: 'r2' }),
    );

    const resposta = await fetchAutenticado(url('/api/v1/me/'));

    expect(resposta.status).toBe(200);
    expect(chamadas).toHaveLength(2); // refresh + a própria requisição, sem 401 no meio
  });

  it('abertura: as consultas esperam a única renovação e saem todas juntas', async () => {
    localStorage.setItem(CHAVE_REFRESH, 'r1');
    let liberarRefresh: () => void = () => undefined;
    const refreshPendente = new Promise<void>((r) => (liberarRefresh = r));
    const { chamadas, refreshes } = simularBackend(apiQueAceita('a2'), async () => {
      await refreshPendente;
      return json({ access: 'a2', refresh: 'r2' });
    });

    const caminhos = ['/api/v1/dashboard/resumo/', '/api/v1/ocorrencias/', '/api/v1/transacoes/'];
    const respostas = Promise.all(caminhos.map((c) => fetchAutenticado(url(c))));
    await Promise.resolve();
    expect(chamadas).toHaveLength(1); // só o refresh no ar; as consultas esperam
    liberarRefresh();

    expect((await respostas).map((r) => r.status)).toEqual([200, 200, 200]);
    expect(refreshes()).toHaveLength(1);
    expect(chamadas.slice(1).map((r) => r.headers.get('Authorization'))).toEqual([
      'Bearer a2',
      'Bearer a2',
      'Bearer a2',
    ]);
  });

  it('refresh recusado encerra a sessão e avisa os ouvintes', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    const ouvinte = vi.fn();
    aoExpirarSessao(ouvinte);
    simularBackend(apiQueAceita('nenhum'), () => json({ detail: 'expirado' }, 401));

    const resposta = await fetchAutenticado(url('/api/v1/me/'));

    expect(resposta.status).toBe(401);
    expect(ouvinte).toHaveBeenCalledOnce();
    expect(lerRefresh()).toBeNull();
    expect(lerAccess()).toBeNull();
  });

  it('falha de rede na renovação não encerra a sessão (offline)', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    const ouvinte = vi.fn();
    aoExpirarSessao(ouvinte);
    simularBackend(apiQueAceita('a2'), () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(fetchAutenticado(url('/api/v1/me/'))).rejects.toThrow(TypeError);
    expect(ouvinte).not.toHaveBeenCalled();
    expect(lerRefresh()).toBe('r1');
  });

  it('erro 5xx na renovação não encerra a sessão', async () => {
    definirTokens({ access: 'vencido', refresh: 'r1' });
    simularBackend(apiQueAceita('a2'), () => json({}, 503));

    await expect(fetchAutenticado(url('/api/v1/me/'))).rejects.toThrow(/HTTP 503/);
    expect(lerRefresh()).toBe('r1');
  });

  it('rotas de login e registro não recebem Bearer nem disparam renovação', async () => {
    definirTokens({ access: 'a1', refresh: 'r1' });
    const { chamadas } = simularBackend(() => json({ detail: 'E-mail ou senha inválidos.' }, 401));

    const resposta = await fetchAutenticado(url('/api/v1/auth/login/'));

    expect(resposta.status).toBe(401);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.headers.get('Authorization')).toBeNull();
    expect(lerRefresh()).toBe('r1');
  });
});

describe('renovarAccess entre abas', () => {
  it('relê o refresh dentro da trava: usa o que outra aba acabou de gravar', async () => {
    definirTokens({ access: 'a1', refresh: 'r1' });
    // Outra aba renovou enquanto esta esperava a trava.
    localStorage.setItem(CHAVE_REFRESH, 'r2-da-outra-aba');
    const { refreshes } = simularBackend(apiQueAceita(), async (r) => {
      expect(await r.json()).toEqual({ refresh: 'r2-da-outra-aba' });
      return json({ access: 'a3', refresh: 'r3' });
    });

    await expect(renovarAccess()).resolves.toBe('a3');
    expect(refreshes()).toHaveLength(1);
  });

  it('usa navigator.locks quando disponível', async () => {
    definirTokens({ access: 'a1', refresh: 'r1' });
    const request = vi.fn((_nome: string, tarefa: () => Promise<unknown>) => tarefa());
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'locks');
    });
    simularBackend(apiQueAceita(), () => json({ access: 'a2', refresh: 'r2' }));

    await renovarAccess();

    expect(request).toHaveBeenCalledWith('financeiro.renovar-sessao', expect.any(Function));
  });

  it('sem refresh, não chama o backend', async () => {
    const { chamadas } = simularBackend(apiQueAceita());
    await expect(renovarAccess()).resolves.toBeNull();
    expect(chamadas).toHaveLength(0);
  });
});
