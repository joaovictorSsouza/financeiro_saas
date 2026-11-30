import { Outlet } from 'react-router';

import { BannerOffline } from '@/pwa/BannerOffline';

import { BarraInferior } from './BarraInferior';

/** Telas logadas: conteúdo rolável + barra inferior fixa com as 5 abas. */
export function LayoutApp() {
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
