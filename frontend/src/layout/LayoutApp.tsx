import { Outlet } from 'react-router';

import { useCategorias, useContas } from '@/api/consultas';

import { BannerOffline } from '@/pwa/BannerOffline';

import { BarraInferior } from './BarraInferior';
import { usePrefetchAbas } from './usePrefetchAbas';

/** Telas logadas: conteúdo rolável + barra inferior fixa com as 5 abas. */
export function LayoutApp() {
  // Pré-carrega o que o lançamento rápido usa: ao tocar no "+", o formulário abre pronto e
  // o foco cai no valor no mesmo toque (no iPhone, só assim o teclado abre sozinho).
  useContas();
  useCategorias();
  // E o que as abas mostram, para a troca de aba já ter dados.
  usePrefetchAbas();
  return (
    <div className="min-h-dvh">
      <BannerOffline />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-3.5 pt-safe px-safe pb-[calc(92px+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
      <BarraInferior />
    </div>
  );
}
