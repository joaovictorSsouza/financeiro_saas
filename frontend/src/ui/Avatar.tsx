import type { ReactNode } from 'react';

import { cx } from './classes';

type AvatarProps = {
  /** Cor da categoria (hex). Sem cor: avatar tracejado de "sem categoria". */
  cor?: string | null;
  children: ReactNode;
  rotulo?: string;
  forma?: 'circulo' | 'quadrado';
  className?: string;
};

/** Iniciais ou ícone sobre um fundo tingido com a cor da categoria. */
export function Avatar({ cor, children, rotulo, forma = 'circulo', className }: AvatarProps) {
  const classes = cx(
    'flex size-[38px] shrink-0 items-center justify-center text-[13px] font-semibold',
    forma === 'circulo' ? 'rounded-full' : 'rounded-xl',
    className,
  );
  if (!cor) {
    return (
      <span
        role={rotulo ? 'img' : undefined}
        aria-label={rotulo}
        className={cx(classes, 'border-[1.5px] border-dashed border-mudo text-secundario')}
      >
        {children}
      </span>
    );
  }
  return (
    <span
      role={rotulo ? 'img' : undefined}
      aria-label={rotulo}
      className={classes}
      // Estilo via CSSOM (React), permitido pela CSP `style-src 'self'`.
      style={{ color: cor, backgroundColor: `color-mix(in srgb, ${cor} 18%, #171b1f)` }}
    >
      {children}
    </span>
  );
}
