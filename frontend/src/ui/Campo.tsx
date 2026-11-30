import { useId, type ComponentProps, type ReactNode } from 'react';

import { cx } from './classes';

type CampoProps = ComponentProps<'input'> & {
  rotulo: string;
  erro?: string | undefined;
  dica?: ReactNode;
};

/** Campo de texto com rótulo em cima e erro embaixo (formulários de login, cadastro etc.). */
export function Campo({ rotulo, erro, dica, id, className, ...resto }: CampoProps) {
  const automatico = useId();
  const idCampo = id ?? automatico;
  const idAjuda = `${idCampo}-ajuda`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={idCampo} className="text-[13px] text-secundario">
        {rotulo}
      </label>
      <input
        id={idCampo}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro || dica ? idAjuda : undefined}
        className={cx(
          'h-12 rounded-campo border border-transparent bg-cartao px-4 text-base text-texto placeholder:text-mudo',
          'outline-none focus:border-destaque aria-invalid:border-despesa',
          className,
        )}
        {...resto}
      />
      {(erro ?? dica) && (
        <p id={idAjuda} className={cx('text-xs', erro ? 'text-despesa' : 'text-secundario')}>
          {erro ?? dica}
        </p>
      )}
    </div>
  );
}
