import type { ReactNode } from 'react';

import { cx } from '@/ui/classes';

type TelaRolavelProps = {
  children: ReactNode;
  /** Fixo em cima, fora da rolagem (ex.: aviso de offline). */
  topo?: ReactNode;
  /** Fixo embaixo, fora da rolagem (ex.: barra inferior). */
  rodape?: ReactNode;
  /** Classes do conteúdo (largura máxima, espaçamento, padding de baixo). */
  className?: string;
};

/**
 * App shell: ocupa a área visível inteira e só o conteúdo rola, num único container
 * (`main[data-rolagem]`, ver src/index.css). A faixa da safe area de cima fica fora da
 * rolagem, então nada passa por baixo do relógio do iPhone.
 */
export function TelaRolavel({ children, topo, rodape, className }: TelaRolavelProps) {
  return (
    <div className="flex h-full flex-col pt-safe">
      {topo}
      <main data-rolagem className="min-h-0 flex-1">
        <div className={cx('mx-auto w-full px-safe', className)}>{children}</div>
      </main>
      {rodape}
    </div>
  );
}
