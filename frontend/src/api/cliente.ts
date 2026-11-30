import createClient from 'openapi-fetch';

import { fetchAutenticado } from '@/auth/sessao';

import type { components, paths } from './schema';

export type Esquemas = components['schemas'];

/**
 * Cliente tipado da API (tipos gerados por `pnpm gen:api`). Mesma origem: em produção o
 * nginx repassa /api/ para o backend; em dev, o proxy do Vite.
 */
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: fetchAutenticado,
});
