import type { ComponentProps } from 'react';

import { cx } from './classes';

type ChipProps = ComponentProps<'button'> & {
  ativo?: boolean;
  /** Número em destaque (ex.: transações sem categoria). */
  contador?: number;
};

/** Filtro em pílula. Visualmente 36 px, mas a área de toque tem 44 px. */
export function Chip({ ativo = false, contador, className, children, ...resto }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      className={cx(
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] whitespace-nowrap before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
        ativo ? 'bg-destaque font-semibold text-fundo' : 'bg-cartao text-texto',
        className,
      )}
      {...resto}
    >
      {children}
      {contador !== undefined && contador > 0 && (
        <span className="rounded-[9px] bg-despesa px-1.5 num text-[11px] font-bold text-fundo">
          {contador}
        </span>
      )}
    </button>
  );
}
