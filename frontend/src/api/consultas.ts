import { queryOptions, useQuery } from '@tanstack/react-query';

import { api } from './cliente';
import { exigir } from './erros';

/** Chaves e consultas compartilhadas. Cada tela nova acrescenta as suas aqui. */
export const consultas = {
  me: () =>
    queryOptions({
      queryKey: ['me'],
      queryFn: async ({ signal }) => exigir(await api.GET('/api/v1/me/', { signal })),
      staleTime: 5 * 60_000,
    }),
};

export function useMe() {
  return useQuery(consultas.me());
}
