import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';

import { cx } from './classes';

export function Lista({ className, children, ...resto }: ComponentProps<'ul'>) {
  return (
    <ul
      className={cx('divide-y divide-divisoria rounded-item bg-cartao px-3.5 py-1', className)}
      {...resto}
    >
      {children}
    </ul>
  );
}

type ItemListaProps = {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** Ícone, avatar ou data à esquerda. */
  inicio?: ReactNode;
  /** Valor ou ação à direita. */
  fim?: ReactNode;
  /** Torna a linha inteira tocável. */
  aoTocar?: () => void;
  para?: string;
  esmaecido?: boolean;
  className?: string;
};

export function ItemLista({
  titulo,
  subtitulo,
  inicio,
  fim,
  aoTocar,
  para,
  esmaecido = false,
  className,
}: ItemListaProps) {
  const conteudo = (
    <>
      {inicio}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">{titulo}</span>
        {subtitulo && <span className="truncate text-[11px] text-secundario">{subtitulo}</span>}
      </span>
      {fim}
    </>
  );
  const classes = cx(
    'flex min-h-[60px] w-full items-center gap-3 text-left',
    esmaecido && 'opacity-55',
    className,
  );
  return (
    <li>
      {para ? (
        <Link to={para} className={classes}>
          {conteudo}
        </Link>
      ) : aoTocar ? (
        <button type="button" onClick={aoTocar} className={classes}>
          {conteudo}
        </button>
      ) : (
        <div className={classes}>{conteudo}</div>
      )}
    </li>
  );
}
