import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';

import { ContextoAutenticacao, type ContextoAuth } from '@/auth/contexto';

export function authFalsa(parcial: Partial<ContextoAuth> = {}): ContextoAuth {
  return {
    estado: 'anonimo',
    entrar: vi.fn(async () => undefined),
    registrar: vi.fn(async () => undefined),
    sair: vi.fn(async () => undefined),
    ...parcial,
  };
}

/** Renderiza rotas com router em memória, QueryClient novo e auth falsa. */
export function renderizarRotas(
  rotas: RouteObject[],
  { inicial = '/', auth = authFalsa() }: { inicial?: string; auth?: ContextoAuth } = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(rotas, { initialEntries: [inicial] });
  const resultado = render(
    <QueryClientProvider client={queryClient}>
      <ContextoAutenticacao value={auth}>
        <RouterProvider router={router} />
      </ContextoAutenticacao>
    </QueryClientProvider>,
  );
  return { ...resultado, router, queryClient };
}

export function comQueryClient(elemento: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{elemento}</QueryClientProvider>);
}
