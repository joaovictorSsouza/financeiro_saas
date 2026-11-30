import { Outlet } from 'react-router';

import { useCategorias, useContas } from '@/api/consultas';

import { BannerOffline } from '@/pwa/BannerOffline';

import { BarraInferior } from './BarraInferior';
import { TelaRolavel } from './TelaRolavel';
import { usePrefetchAbas } from './usePrefetchAbas';

/** Telas logadas: só o conteúdo rola; a barra inferior com as 5 abas fica fixa embaixo. */
export function LayoutApp() {
  // Pré-carrega o que o lançamento rápido usa: ao tocar no "+", o formulário abre pronto e
  // o foco cai no valor no mesmo toque (no iPhone, só assim o teclado abre sozinho).
  useContas();
  useCategorias();
  // E o que as abas mostram, para a troca de aba já ter dados.
  usePrefetchAbas();
  return (
    <TelaRolavel
      topo={<BannerOffline />}
      rodape={<BarraInferior />}
      className="flex max-w-xl flex-col gap-3.5 pb-6"
    >
      <Outlet />
    </TelaRolavel>
  );
}
