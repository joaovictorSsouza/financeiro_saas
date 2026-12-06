import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';

import { ContextoAutenticacao, type ContextoAuth } from '@/auth/contexto';
import { ProvedorAvisos } from '@/estado/ProvedorAvisos';
import { ProvedorMes } from '@/estado/mes';
import { Sincronizacao } from '@/layout/Sincronizacao';
import { criarQueryClient } from '@/lib/queryClient';

export function authFalsa(parcial: Partial<ContextoAuth> = {}): ContextoAuth {
  return {
    estado: 'anonimo',
    entrar: vi.fn(async () => undefined),
    registrar: vi.fn(async () => undefined),
    sair: vi.fn(async () => undefined),
    ...parcial,
  };
}

/** Renderiza rotas com router em memória, QueryClient novo (o do app, com a sincronização
 * depois das escritas, sem retry e sem o prefetch das abas), auth falsa, mês e avisos. */
export function renderizarRotas(
  rotas: RouteObject[],
  { inicial = '/', auth = authFalsa() }: { inicial?: string; auth?: ContextoAuth } = {},
) {
  const queryClient = criarQueryClient({ retry: false });
  const router = createMemoryRouter(rotas, { initialEntries: [inicial] });
  const resultado = render(
    <QueryClientProvider client={queryClient}>
      <ContextoAutenticacao value={auth}>
        <ProvedorMes>
          <ProvedorAvisos>
            <Sincronizacao prefetch={false} />
            <RouterProvider router={router} />
          </ProvedorAvisos>
        </ProvedorMes>
      </ContextoAutenticacao>
    </QueryClientProvider>,
  );
  return { ...resultado, router, queryClient };
}

export function comQueryClient(elemento: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{elemento}</QueryClientProvider>);
}
