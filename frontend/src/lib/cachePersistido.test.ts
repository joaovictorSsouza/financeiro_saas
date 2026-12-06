import { QueryClient } from '@tanstack/react-query';

import {
  IDADE_MAXIMA_MS,
  apagarCachePersistido,
  gravarCacheAgora,
  persistirCache,
  restaurarCache,
} from './cachePersistido';

const comSessao = () => true;
const semSessao = () => false;

function clienteComDados() {
  const cliente = new QueryClient();
  cliente.setQueryData(['me'], { id: 'u1', nome: 'Ana' });
  cliente.setQueryData(['dashboard', 'resumo', '2026-11'], { saldo_atual: 123 });
  cliente.setQueryData(['contas'], [{ id: 'c1' }]);
  cliente.setQueryData(['outro-assunto'], { nao: 'salva' });
  return cliente;
}

describe('cache persistido', () => {
  it('grava as consultas dos grupos conhecidos e restaura num cliente novo', () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    const novo = new QueryClient();
    expect(restaurarCache(novo)).toBe(true);
    expect(novo.getQueryData(['dashboard', 'resumo', '2026-11'])).toEqual({ saldo_atual: 123 });
    expect(novo.getQueryData(['contas'])).toEqual([{ id: 'c1' }]);
    expect(novo.getQueryData(['outro-assunto'])).toBeUndefined();
  });

  it('não grava sem sessão', () => {
    gravarCacheAgora(clienteComDados(), semSessao);
    expect(localStorage.getItem('financeiro.cache')).toBeNull();
  });

  it('descarta o que tem mais de 24 h', () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    const novo = new QueryClient();
    expect(restaurarCache(novo, Date.now() + IDADE_MAXIMA_MS + 1)).toBe(false);
    expect(novo.getQueryData(['contas'])).toBeUndefined();
    expect(localStorage.getItem('financeiro.cache')).toBeNull();
  });

  it('descarta outra versão do formato e JSON quebrado', () => {
    localStorage.setItem(
      'financeiro.cache',
      JSON.stringify({ versao: 999, salvoEm: Date.now(), estado: {} }),
    );
    expect(restaurarCache(new QueryClient())).toBe(false);
    localStorage.setItem('financeiro.cache', '{quebrado');
    expect(restaurarCache(new QueryClient())).toBe(false);
  });

  it('apagar remove a cópia (logout e login)', () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    apagarCachePersistido();
    expect(localStorage.getItem('financeiro.cache')).toBeNull();
  });

  it('grava sozinho depois de uma consulta bem-sucedida', async () => {
    const cliente = new QueryClient();
    const desligar = persistirCache(cliente, comSessao);
    await cliente.query({ queryKey: ['me'], queryFn: () => ({ id: 'u1', nome: 'Ana' }) });
    await vi.waitFor(() => expect(localStorage.getItem('financeiro.cache')).not.toBeNull(), {
      timeout: 2000,
    });
    desligar();
  });

  it('restaura tudo como velho: a tela mostra e busca de novo, mesmo com cópia recente', () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    const novo = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    restaurarCache(novo);
    const resumo = novo.getQueryCache().find({ queryKey: ['dashboard', 'resumo', '2026-11'] });
    expect(resumo?.state.isInvalidated).toBe(true);
    expect(resumo?.isStaleByTime(60_000)).toBe(true);
  });

  it('sem saber de quem são os dados, não grava', () => {
    const cliente = clienteComDados();
    cliente.removeQueries({ queryKey: ['me'] });
    gravarCacheAgora(cliente, comSessao);
    expect(localStorage.getItem('financeiro.cache')).toBeNull();
  });

  it('cópia de outro usuário: apaga e recomeça as consultas', async () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    const novo = new QueryClient();
    restaurarCache(novo);
    const desligar = persistirCache(novo, comSessao);
    await novo.query({ queryKey: ['me'], queryFn: () => ({ id: 'u2', nome: 'Bia' }) });
    expect(localStorage.getItem('financeiro.cache')).toBeNull();
    expect(novo.getQueryData(['dashboard', 'resumo', '2026-11'])).toBeUndefined();
    expect(novo.getQueryData(['contas'])).toBeUndefined();
    desligar();
  });

  it('cópia do mesmo usuário continua', async () => {
    gravarCacheAgora(clienteComDados(), comSessao);
    const novo = new QueryClient();
    restaurarCache(novo);
    const desligar = persistirCache(novo, comSessao);
    await novo.query({ queryKey: ['me'], queryFn: () => ({ id: 'u1', nome: 'Ana' }) });
    expect(novo.getQueryData(['contas'])).toEqual([{ id: 'c1' }]);
    desligar();
  });
});
