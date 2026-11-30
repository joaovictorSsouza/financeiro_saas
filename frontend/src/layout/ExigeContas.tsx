import { Navigate, Outlet } from 'react-router';

import { useContas } from '@/api/consultas';

/**
 * Primeiro acesso: sem nenhuma conta cadastrada, o app leva ao assistente (/boas-vindas).
 * Enquanto a lista carrega (ou se falhar), a tela segue normalmente.
 */
export function ExigeContas() {
  const { data: contas, isSuccess } = useContas();
  if (isSuccess && contas.length === 0) return <Navigate to="/boas-vindas" replace />;
  return <Outlet />;
}
