import { QueryClient } from '@tanstack/react-query';

import { ErroApi } from '@/api/erros';

export function criarQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Ao voltar para o app (visibilitychange) e ao reconectar, busca de novo.
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        // Erros 4xx não melhoram tentando de novo.
        retry: (tentativas, erro) =>
          !(erro instanceof ErroApi && erro.status < 500) && tentativas < 2,
      },
      mutations: { retry: false },
    },
  });
}
