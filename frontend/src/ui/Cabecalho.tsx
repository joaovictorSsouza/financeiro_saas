import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router';

import { classesCabecalhoFixo, cx } from './classes';

type CabecalhoProps = {
  titulo: string;
  /** Conteúdo à direita (botão "+", seletor de mês...). */
  direita?: ReactNode;
  /** Mostra "voltar" para esta rota. */
  voltarPara?: string;
};

export function Cabecalho({ titulo, direita, voltarPara }: CabecalhoProps) {
  return (
    <header
      className={cx(classesCabecalhoFixo, 'flex min-h-11 items-center justify-between gap-3 px-1')}
    >
      <div className="flex min-w-0 items-center gap-1">
        {voltarPara && (
          <Link
            to={voltarPara}
            aria-label="Voltar"
            className="-ml-3 inline-flex size-11 items-center justify-center text-texto"
          >
            <ChevronLeft aria-hidden className="size-[22px]" />
          </Link>
        )}
        <h1 className="truncate num text-[26px] font-semibold">{titulo}</h1>
      </div>
      {direita}
    </header>
  );
}
