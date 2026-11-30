import { Navigate, Outlet, useLocation } from 'react-router';

import { TelaAbertura } from '@/layout/TelaAbertura';

import { useAuth } from './contexto';

export type EstadoNavegacaoLogin = { de?: string };

/** Só entra logado; senão vai para o login e volta para cá depois. */
export function RotaProtegida() {
  const { estado } = useAuth();
  const local = useLocation();
  if (estado === 'verificando') return <TelaAbertura />;
  if (estado === 'anonimo') {
    const destino: EstadoNavegacaoLogin = { de: local.pathname + local.search };
    return <Navigate to="/login" replace state={destino} />;
  }
  return <Outlet />;
}

/** Login e registro: quem já está logado vai para o início. */
export function RotaPublica() {
  const { estado } = useAuth();
  if (estado === 'verificando') return <TelaAbertura />;
  if (estado === 'autenticado') return <Navigate to="/" replace />;
  return <Outlet />;
}
