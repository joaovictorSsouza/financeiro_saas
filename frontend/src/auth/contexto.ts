import { createContext, use } from 'react';

import type { Esquemas } from '@/api/cliente';

export type EstadoAuth = 'verificando' | 'autenticado' | 'anonimo';

export type ContextoAuth = {
  estado: EstadoAuth;
  entrar: (dados: Esquemas['LoginRequest']) => Promise<void>;
  registrar: (dados: Esquemas['RegistroRequest']) => Promise<void>;
  sair: () => Promise<void>;
};

export const ContextoAutenticacao = createContext<ContextoAuth | null>(null);

export function useAuth(): ContextoAuth {
  const contexto = use(ContextoAutenticacao);
  if (!contexto) throw new Error('useAuth precisa estar dentro de <ProvedorAuth>.');
  return contexto;
}
