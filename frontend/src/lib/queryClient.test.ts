import { QueryObserver } from '@tanstack/react-query';

import { acompanharVoltaDoSegundoPlano, criarQueryClient } from './queryClient';

function definirVisibilidade(estado: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('volta do segundo plano', () => {
  afterEach(() => {
    definirVisibilidade('visible');
  });

  async function telaComConsulta() {
    acompanharVoltaDoSegundoPlano();
    const cliente = criarQueryClient({ retry: false });
    cliente.mount();
    const queryFn = vi.fn(() => Promise.resolve({ saldo_atual: 1 }));
    const tela = new QueryObserver(cliente, {
      queryKey: ['dashboard', 'resumo', '2026-11'],
      queryFn,
    });
    const desligar = tela.subscribe(() => undefined);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    return {
      queryFn,
      fim: () => {
        desligar();
        cliente.unmount();
      },
    };
  }

  it('a tela busca de novo ao voltar (visibilitychange), mesmo com dados de 1 s (staleTime 60 s)', async () => {
    const { queryFn, fim } = await telaComConsulta();
    definirVisibilidade('hidden');
    expect(queryFn).toHaveBeenCalledTimes(1);
    definirVisibilidade('visible');
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    fim();
  });

  it('a página restaurada do bfcache (pageshow) também busca de novo', async () => {
    const { queryFn, fim } = await telaComConsulta();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    fim();
  });
});
