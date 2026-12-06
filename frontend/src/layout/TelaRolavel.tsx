import { RefreshCw } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

import { cx } from '@/ui/classes';

import { LIMIAR_PX, usePuxarParaAtualizar } from './puxarParaAtualizar';

type TelaRolavelProps = {
  children: ReactNode;
  /** Fixo em cima, fora da rolagem (ex.: aviso de offline). */
  topo?: ReactNode;
  /** Fixo embaixo, fora da rolagem (ex.: barra inferior). */
  rodape?: ReactNode;
  /** Classes do conteúdo (largura máxima, espaçamento, padding de baixo). */
  className?: string;
  /** Liga o "puxar para atualizar" no topo da rolagem. */
  aoPuxar?: () => Promise<unknown>;
};

/**
 * App shell: ocupa a área visível inteira e só o conteúdo rola, num único container
 * (`main[data-rolagem]`, ver src/index.css). A faixa da safe area de cima fica fora da
 * rolagem, então nada passa por baixo do relógio do iPhone.
 */
export function TelaRolavel({ children, topo, rodape, className, aoPuxar }: TelaRolavelProps) {
  const rolagem = useRef<HTMLElement>(null);
  const { distancia, atualizando } = usePuxarParaAtualizar(rolagem, aoPuxar);
  const progresso = Math.min(1, distancia / LIMIAR_PX);
  return (
    <div className="relative flex h-full flex-col pt-safe">
      {topo}
      {(distancia > 0 || atualizando) && (
        <div className="pointer-events-none relative z-30 h-0">
          <div
            {...(atualizando
              ? { role: 'progressbar', 'aria-label': 'Atualizando' }
              : { 'aria-hidden': true })}
            data-puxar
            className="absolute top-0 left-1/2 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-divisoria bg-elevado text-destaque shadow-lg"
            style={{
              transform: `translate(-50%, ${String(distancia - 28)}px)`,
              opacity: atualizando ? 1 : progresso,
            }}
          >
            <RefreshCw
              aria-hidden
              className={cx('size-4', atualizando && 'animate-spin')}
              style={
                atualizando ? undefined : { transform: `rotate(${String(progresso * 270)}deg)` }
              }
            />
          </div>
        </div>
      )}
      <main ref={rolagem} data-rolagem className="min-h-0 flex-1">
        <div className={cx('mx-auto w-full px-safe', className)}>{children}</div>
      </main>
      {rodape}
    </div>
  );
}
