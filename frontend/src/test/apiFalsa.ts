/**
 * API falsa para testes de tela: troca o `fetch` global por rotas em memória.
 * Chave: "MÉTODO /caminho/" com `:id` para partes variáveis, ex.: "PATCH /api/v1/transacoes/:id/".
 */
export type Chamada = {
  metodo: string;
  caminho: string;
  query: URLSearchParams;
  corpo: unknown;
  params: Record<string, string>;
};

type Rota = (chamada: Chamada) => unknown;

/** Resposta com status explícito (ex.: erro 400). */
export class RespostaFalsa {
  constructor(
    readonly status: number,
    readonly corpo: unknown = {},
  ) {}
}

export function pagina<T>(results: T[]) {
  return { count: results.length, next: null, previous: null, results };
}

function casar(padrao: string, caminho: string): Record<string, string> | null {
  const nomes: string[] = [];
  const regex = new RegExp(
    '^' +
      padrao.replace(/:([a-z]+)/g, (_, nome: string) => {
        nomes.push(nome);
        return '([^/]+)';
      }) +
      '$',
  );
  const resultado = regex.exec(caminho);
  if (!resultado) return null;
  return Object.fromEntries(nomes.map((n, i) => [n, resultado[i + 1] ?? '']));
}

export function apiFalsa(rotas: Record<string, Rota>) {
  const chamadas: Chamada[] = [];
  const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const requisicao = new Request(entrada, init);
    const url = new URL(requisicao.url);
    const texto = requisicao.method === 'GET' ? '' : await requisicao.text();
    for (const [chave, rota] of Object.entries(rotas)) {
      const [metodo, padrao = ''] = chave.split(' ');
      if (metodo !== requisicao.method) continue;
      const params = casar(padrao, url.pathname);
      if (!params) continue;
      const chamada: Chamada = {
        metodo: requisicao.method,
        caminho: url.pathname,
        query: url.searchParams,
        corpo: texto ? (JSON.parse(texto) as unknown) : undefined,
        params,
      };
      chamadas.push(chamada);
      const resposta = await rota(chamada);
      if (resposta instanceof Response) return resposta;
      if (resposta instanceof RespostaFalsa) {
        return new Response(JSON.stringify(resposta.corpo), {
          status: resposta.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (resposta === undefined) return new Response(null, { status: 204 });
      return new Response(JSON.stringify(resposta), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Rota não simulada: ${requisicao.method} ${url.pathname}`);
  });
  vi.stubGlobal('fetch', fetchFalso);
  const de = (chave: string) => {
    const [metodo, padrao = ''] = chave.split(' ');
    return chamadas.filter((c) => c.metodo === metodo && casar(padrao, c.caminho));
  };
  return { chamadas, de };
}
