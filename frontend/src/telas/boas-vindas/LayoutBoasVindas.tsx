import type { ReactNode } from 'react';

import { TelaRolavel } from '@/layout/TelaRolavel';

export function LayoutBoasVindas({
  passo,
  titulo,
  descricao,
  children,
  rodape,
}: {
  passo: 1 | 2;
  titulo: string;
  descricao: string;
  children: ReactNode;
  rodape: ReactNode;
}) {
  return (
    <TelaRolavel
      // O rodapé (botões) fica fora da rolagem, sempre à vista.
      rodape={
        <div className="mx-auto flex w-full max-w-xl shrink-0 flex-col gap-2 pt-2 px-safe pb-safe teclado:pb-3">
          {rodape}
        </div>
      }
      className="flex min-h-full max-w-xl flex-col gap-5 pb-4"
    >
      <div className="flex flex-col gap-3 pt-4">
        <div
          role="progressbar"
          aria-label={`Passo ${passo} de 2`}
          aria-valuemin={1}
          aria-valuemax={2}
          aria-valuenow={passo}
          className="grid grid-cols-2 gap-2"
        >
          <span className="h-1 rounded-full bg-destaque" />
          <span className={`h-1 rounded-full ${passo === 2 ? 'bg-destaque' : 'bg-divisoria'}`} />
        </div>
        <span className="text-xs text-secundario">Passo {passo} de 2</span>
        <h1 className="num text-[28px] leading-tight font-semibold">{titulo}</h1>
        <p className="text-sm text-secundario">{descricao}</p>
      </div>
      <div className="flex flex-1 flex-col gap-4">{children}</div>
    </TelaRolavel>
  );
}

/** Atalho em bloco (ícone + rótulo) para começar um cadastro. */
export function Atalho({
  rotulo,
  icone,
  onClick,
}: {
  rotulo: string;
  icone: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[76px] flex-col items-start justify-between gap-2 rounded-cartao bg-cartao p-4 text-left text-sm font-medium hover:bg-elevado"
    >
      <span aria-hidden className="text-destaque">
        {icone}
      </span>
      {rotulo}
    </button>
  );
}
