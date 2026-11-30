/** Erro de uma resposta da API (status ≥ 400), com o corpo já lido. */
export class ErroApi extends Error {
  readonly status: number;
  readonly dados: unknown;

  constructor(status: number, dados: unknown) {
    super(mensagemDoErro(status, dados));
    this.name = 'ErroApi';
    this.status = status;
    this.dados = dados;
  }
}

type Resultado<T> = { data?: T; error?: unknown; response: Response };

/** Devolve `data` ou lança `ErroApi`. Use dentro de `queryFn`/`mutationFn`. */
export function exigir<T>(resultado: Resultado<T>): T {
  const { data, error, response } = resultado;
  if (!response.ok || error !== undefined) {
    throw new ErroApi(response.status, error);
  }
  return data as T;
}

function primeiraMensagem(valor: unknown): string | null {
  if (typeof valor === 'string') return valor;
  if (Array.isArray(valor)) {
    for (const item of valor) {
      const mensagem = primeiraMensagem(item);
      if (mensagem) return mensagem;
    }
  }
  return null;
}

/** Erros por campo no formato do DRF: `{ campo: ["mensagem"] }`. */
export function errosDeCampo(dados: unknown): Record<string, string> {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return {};
  const erros: Record<string, string> = {};
  for (const [campo, valor] of Object.entries(dados)) {
    const mensagem = primeiraMensagem(valor);
    if (mensagem) erros[campo] = mensagem;
  }
  return erros;
}

function mensagemDoErro(status: number, dados: unknown): string {
  const erros = errosDeCampo(dados);
  const geral = erros.detail ?? erros.non_field_errors;
  if (geral) return geral;
  if (status === 429) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
  if (status >= 500) return 'O servidor não respondeu como esperado. Tente de novo.';
  const primeira = Object.values(erros)[0];
  return primeira ?? `Erro inesperado (HTTP ${status}).`;
}

/** Falha de rede (sem conexão, DNS, servidor fora do ar). */
export function ehErroDeRede(erro: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return erro instanceof TypeError;
}

/** Mensagem amigável para qualquer erro. */
export function mensagemAmigavel(erro: unknown): string {
  if (ehErroDeRede(erro)) return 'Sem conexão. Confira a internet e tente de novo.';
  if (erro instanceof ErroApi) return erro.message;
  return 'Algo deu errado. Tente de novo.';
}
