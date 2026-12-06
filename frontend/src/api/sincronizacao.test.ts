import {
  MutationObserver,
  QueryObserver,
  onlineManager,
  type QueryClient,
} from '@tanstack/react-query';

import { criarQueryClient } from '@/lib/queryClient';

import { ErroApi } from './erros';
import {
  LIMITE_ESPERA_MS,
  definirAtualizacaoExtra,
  definirAvisoDeFalha,
  type MetaMutacao,
} from './sincronizacao';

const RESUMO = ['dashboard', 'resumo', '2026-11'];

function clienteComDados() {
  const cliente = criarQueryClient({ retry: false });
  cliente.setQueryData(RESUMO, { saldo_atual: 100 });
  cliente.setQueryData(['contas'], [{ id: 'c1' }]);
  cliente.setQueryData(['regras', 'lista'], []);
  cliente.setQueryData(['ocorrencias', '2026-11'], []);
  return cliente;
}

function gravar(cliente: QueryClient, { meta, falha }: { meta?: MetaMutacao; falha?: Error } = {}) {
  const observador = new MutationObserver(cliente, {
    meta,
    mutationFn: async () => {
      await Promise.resolve();
      if (falha) throw falha;
      return { ok: true };
    },
  });
  return observador.mutate();
}

function invalidadas(cliente: QueryClient) {
  return cliente
    .getQueryCache()
    .findAll()
    .filter((q) => q.state.isInvalidated)
    .map((q) => q.queryKey);
}

describe('MutationCache: toda escrita invalida e refaz os dados', () => {
  it('uma mutação bem-sucedida invalida todas as consultas', async () => {
    const cliente = clienteComDados();
    await gravar(cliente);
    expect(invalidadas(cliente)).toHaveLength(4);
  });

  it('a mutação com meta invalidar: false não invalida nada', async () => {
    const cliente = clienteComDados();
    await gravar(cliente, { meta: { invalidar: false } });
    expect(invalidadas(cliente)).toEqual([]);
  });

  it('uma mutação que falha não invalida', async () => {
    const cliente = clienteComDados();
    await expect(gravar(cliente, { falha: new ErroApi(400, {}) })).rejects.toThrow();
    expect(invalidadas(cliente)).toEqual([]);
  });

  it('a mutação só termina depois que as consultas da tela voltam com os dados novos', async () => {
    const cliente = clienteComDados();
    let saldo = 100;
    const tela = new QueryObserver(cliente, {
      queryKey: RESUMO,
      queryFn: () => Promise.resolve({ saldo_atual: saldo }),
    });
    const desligar = tela.subscribe(() => undefined);
    saldo = 70;
    await gravar(cliente);
    expect(cliente.getQueryData(RESUMO)).toEqual({ saldo_atual: 70 });
    desligar();
  });

  it('também refaz as consultas do mês aberto, mesmo fora da tela', async () => {
    const cliente = clienteComDados();
    const extra = vi.fn(() => Promise.resolve());
    const desfazer = definirAtualizacaoExtra(extra);
    await gravar(cliente);
    expect(extra).toHaveBeenCalledWith(cliente);
    desfazer();
  });

  it('esperar: false invalida, mas não segura a mutação', async () => {
    const cliente = clienteComDados();
    let soltar: () => void = () => undefined;
    const desfazer = definirAtualizacaoExtra(
      () =>
        new Promise<void>((resolver) => {
          soltar = resolver;
        }),
    );
    await gravar(cliente, { meta: { esperar: false } });
    expect(invalidadas(cliente)).toHaveLength(4);
    soltar();
    desfazer();
  });

  it(`não espera mais que ${String(LIMITE_ESPERA_MS)} ms: o refetch continua em segundo plano`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const cliente = clienteComDados();
    const desfazer = definirAtualizacaoExtra(() => new Promise(() => undefined));
    let terminou = false;
    void gravar(cliente).then(() => {
      terminou = true;
    });
    await vi.advanceTimersByTimeAsync(LIMITE_ESPERA_MS - 100);
    expect(terminou).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(terminou).toBe(true);
    desfazer();
  });

  it('uma busca fora da tela que começou antes da gravação não deixa o dado velho "fresco"', async () => {
    // A causa do bug: o prefetch do resumo ainda estava a caminho quando o lançamento foi
    // salvo; ao chegar (com o saldo de antes), apagava a invalidação e valia por 60 s.
    const cliente = clienteComDados();
    let saldoNoServidor = 100;
    let soltarAntiga: () => void = () => undefined;
    let chamadas = 0;
    const queryFn = () => {
      chamadas += 1;
      const saldo = saldoNoServidor; // lido na hora em que a busca começou
      if (chamadas === 1) {
        return new Promise<{ saldo_atual: number }>((resolver) => {
          soltarAntiga = () => {
            resolver({ saldo_atual: saldo });
          };
        });
      }
      return Promise.resolve({ saldo_atual: saldo });
    };
    cliente.removeQueries({ queryKey: RESUMO });
    const prefetch = cliente.query({ queryKey: RESUMO, queryFn }).catch(() => undefined);

    saldoNoServidor = 70;
    const desfazer = definirAtualizacaoExtra((c) => c.query({ queryKey: RESUMO, queryFn }));
    await gravar(cliente);
    soltarAntiga(); // a resposta antiga chega depois
    await prefetch;

    const resumo = cliente.getQueryCache().find({ queryKey: RESUMO });
    expect(resumo?.state.data).toEqual({ saldo_atual: 70 });
    desfazer();
  });

  it('a busca cancelada que já tinha dados continua mostrando-os (sem erro na tela)', async () => {
    const cliente = clienteComDados();
    let primeira = true;
    const queryFn = () => {
      if (primeira) {
        primeira = false;
        return new Promise<{ saldo_atual: number }>(() => undefined); // nunca volta
      }
      return Promise.resolve({ saldo_atual: 70 });
    };
    void cliente.query({ queryKey: RESUMO, queryFn, staleTime: 0 }).catch(() => undefined);
    const durante: unknown[] = [];
    const desfazer = definirAtualizacaoExtra((c) => {
      const estado = c.getQueryCache().find({ queryKey: RESUMO })?.state;
      durante.push({ status: estado?.status, data: estado?.data });
      return Promise.resolve();
    });
    await gravar(cliente);
    expect(durante).toEqual([{ status: 'success', data: { saldo_atual: 100 } }]);
    expect(cliente.getQueryData(RESUMO)).toEqual({ saldo_atual: 70 });
    desfazer();
  });
});

describe('MutationCache: aviso quando a gravação falha', () => {
  it('sem tratamento na tela, mostra o aviso global', async () => {
    const avisar = vi.fn();
    const desfazer = definirAvisoDeFalha(avisar);
    const erro = new ErroApi(400, { detail: 'Valor inválido.' });
    await expect(gravar(clienteComDados(), { falha: erro })).rejects.toThrow();
    expect(avisar).toHaveBeenCalledWith('Não foi salvo. Valor inválido.');
    desfazer();
  });

  it('com meta erroTratado, não duplica o erro que o formulário já mostra', async () => {
    const avisar = vi.fn();
    const desfazer = definirAvisoDeFalha(avisar);
    const erro = new ErroApi(400, { detail: 'Valor inválido.' });
    await expect(
      gravar(clienteComDados(), { falha: erro, meta: { erroTratado: true } }),
    ).rejects.toThrow();
    expect(avisar).not.toHaveBeenCalled();
    desfazer();
  });

  it('sem conexão, o aviso sempre aparece', async () => {
    const avisar = vi.fn();
    const desfazer = definirAvisoDeFalha(avisar);
    await expect(
      gravar(clienteComDados(), {
        falha: new TypeError('Failed to fetch'),
        meta: { erroTratado: true },
      }),
    ).rejects.toThrow();
    expect(avisar).toHaveBeenCalledWith(expect.stringMatching(/^Sem conexão: nada foi salvo/));
    desfazer();
  });

  it('offline, a gravação falha na hora em vez de ficar pausada', async () => {
    onlineManager.setOnline(false);
    try {
      const avisar = vi.fn();
      const desfazer = definirAvisoDeFalha(avisar);
      await expect(
        gravar(clienteComDados(), { falha: new TypeError('Failed to fetch') }),
      ).rejects.toThrow();
      expect(avisar).toHaveBeenCalledTimes(1);
      desfazer();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
