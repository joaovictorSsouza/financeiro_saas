import { LoaderCircle } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

import { cx } from './classes';
import { classesBotao, type TamanhoBotao, type VarianteBotao } from './estilosBotao';

type PropsComuns = {
  variante?: VarianteBotao;
  tamanho?: TamanhoBotao;
  larguraTotal?: boolean;
  icone?: ReactNode;
};

export type BotaoProps = ComponentProps<'button'> & PropsComuns & { carregando?: boolean };

export function Botao({
  variante,
  tamanho,
  larguraTotal,
  icone,
  carregando = false,
  disabled,
  className,
  children,
  type = 'button',
  ...resto
}: BotaoProps) {
  return (
    <button
      type={type}
      disabled={Boolean(disabled) || carregando}
      aria-busy={carregando || undefined}
      className={cx(classesBotao(variante, tamanho, larguraTotal), className)}
      {...resto}
    >
      {carregando ? (
        <LoaderCircle aria-hidden className="size-5 animate-spin" />
      ) : (
        icone && <span aria-hidden>{icone}</span>
      )}
      {children}
    </button>
  );
}

export function BotaoLink({
  variante,
  tamanho,
  larguraTotal,
  icone,
  className,
  children,
  ...resto
}: LinkProps & PropsComuns) {
  return (
    <Link className={cx(classesBotao(variante, tamanho, larguraTotal), className)} {...resto}>
      {icone && <span aria-hidden>{icone}</span>}
      {children}
    </Link>
  );
}

/** Botão redondo de 44 px só com ícone (ex.: ajustes, "+" do topo). */
export function BotaoIcone({
  rotulo,
  className,
  children,
  type = 'button',
  ...resto
}: ComponentProps<'button'> & { rotulo: string }) {
  return (
    <button
      type={type}
      aria-label={rotulo}
      title={rotulo}
      className={cx(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-cartao text-texto hover:bg-elevado',
        className,
      )}
      {...resto}
    >
      {children}
    </button>
  );
}
