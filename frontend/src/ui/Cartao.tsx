import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';

import { cx } from './classes';

type CartaoProps = ComponentProps<'section'> & {
  titulo?: ReactNode;
  /** Link no canto do título (ex.: "Ver tudo"). */
  acao?: { rotulo: string; para: string };
  destaque?: boolean;
};

export function Cartao({
  titulo,
  acao,
  destaque = false,
  className,
  children,
  ...resto
}: CartaoProps) {
  return (
    <section
      className={cx(
        'flex flex-col gap-3.5 p-[18px]',
        destaque ? 'rounded-destaque bg-destaque text-fundo' : 'rounded-cartao bg-cartao',
        className,
      )}
      {...resto}
    >
      {(titulo ?? acao) && (
        <div className="flex items-baseline justify-between gap-3">
          {titulo && <h2 className="text-base font-semibold">{titulo}</h2>}
          {acao && (
            <Link
              to={acao.para}
              className="-my-3 inline-flex min-h-11 items-center text-[13px] text-destaque hover:text-destaque-claro"
            >
              {acao.rotulo}
            </Link>
          )}
        </div>
      )}
      {children}
    </section>
  );
}
