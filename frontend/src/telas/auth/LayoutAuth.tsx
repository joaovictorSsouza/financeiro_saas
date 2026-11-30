import type { ReactNode } from 'react';

import { TelaRolavel } from '@/layout/TelaRolavel';

export function LayoutAuth({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string;
  subtitulo: string;
  children: ReactNode;
}) {
  return (
    <TelaRolavel className="flex min-h-full max-w-md flex-col justify-center gap-8 pb-safe">
      <div className="flex flex-col items-center gap-4 text-center">
        <img src="/icone.svg" alt="" width={64} height={64} className="size-16" />
        <div className="flex flex-col gap-1">
          <h1 className="num text-[28px] font-semibold">{titulo}</h1>
          <p className="text-sm text-secundario">{subtitulo}</p>
        </div>
      </div>
      {children}
    </TelaRolavel>
  );
}

export function ErroGeral({ mensagem }: { mensagem?: string | undefined }) {
  if (!mensagem) return null;
  return (
    <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
      {mensagem}
    </p>
  );
}
