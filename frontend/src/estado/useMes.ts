import { use } from 'react';

import { ContextoMesSelecionado } from './contextoMes';

export function useMes() {
  const contexto = use(ContextoMesSelecionado);
  if (!contexto) throw new Error('useMes precisa estar dentro de <ProvedorMes>.');
  return contexto;
}
