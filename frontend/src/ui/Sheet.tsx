import { useEffect, useRef, type ReactNode } from 'react';

import { cx } from './classes';

type SheetProps = {
  aberto: boolean;
  aoFechar: () => void;
  titulo: string;
  children: ReactNode;
  /** Ação à direita do título (ex.: "Salvar"). */
  acao?: ReactNode;
  className?: string;
};

/**
 * Painel que sobe de baixo (bottom sheet), feito com <dialog> nativo: foco preso no painel,
 * Esc fecha e o resto da página fica inerte.
 */
export function Sheet({ aberto, aoFechar, titulo, children, acao, className }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // O evento "close" de um close() feito por nós chega depois (assíncrono). Se o painel foi
  // reaberto nesse meio tempo (toque rápido), esse evento atrasado não pode fechar o novo.
  const fechamentosPendentes = useRef(0);

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (aberto && !dialogo.open) {
      if (typeof dialogo.showModal === 'function') dialogo.showModal();
      else dialogo.setAttribute('open', '');
    } else if (!aberto && dialogo.open) {
      if (typeof dialogo.close === 'function') {
        fechamentosPendentes.current += 1;
        dialogo.close();
      } else dialogo.removeAttribute('open');
    }
  }, [aberto]);

  return (
    <dialog
      ref={ref}
      aria-label={titulo}
      // "close" e "cancel" não borbulham no DOM, mas o React os propaga pela árvore de
      // componentes: o close de um painel aninhado (ex.: o seletor de categoria dentro do
      // formulário) chegaria aqui e fecharia este painel também. Só vale o do próprio diálogo.
      onClose={(evento) => {
        if (evento.target !== evento.currentTarget) return;
        if (fechamentosPendentes.current > 0) fechamentosPendentes.current -= 1;
        else aoFechar();
      }}
      onCancel={(evento) => {
        if (evento.target !== evento.currentTarget) return;
        evento.preventDefault();
        aoFechar();
      }}
      onClick={(evento) => {
        // Toque no fundo escuro (fora do painel) fecha.
        if (evento.target === evento.currentTarget) aoFechar();
      }}
      // O painel é o único container de rolagem enquanto está aberto: a rolagem não vaza
      // para o fundo (overscroll contido) e o fundo fica travado (src/index.css). Com o
      // teclado aberto, ele sobe junto e cabe na área visível (src/layout/viewport.ts).
      data-rolagem
      className={cx(
        'fixed inset-x-0 top-auto bottom-[var(--fundo-visivel,0px)] m-0 w-full max-w-none',
        'max-h-[calc(var(--altura-visivel,100dvh)*0.92)]',
        'rounded-t-sheet bg-cartao px-5 pt-2.5 pb-safe text-texto backdrop:bg-sobreposicao/80 teclado:pb-3',
        className,
      )}
    >
      {aberto && (
        <div className="flex flex-col gap-4">
          <span aria-hidden className="h-[5px] w-10 self-center rounded-full bg-borda-forte" />
          <div className="grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2">
            <button
              type="button"
              onClick={aoFechar}
              className="inline-flex min-h-11 items-center justify-self-start text-[15px] text-secundario"
            >
              Cancelar
            </button>
            <h2 className="min-w-0 truncate text-center text-base font-semibold">{titulo}</h2>
            <div className="justify-self-end">{acao}</div>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
