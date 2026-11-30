import { useId, type ComponentProps, type ReactNode } from 'react';

import { cx } from './classes';
import { useCampoValor } from './useCampoValor';

/** Bloco escuro com linhas "rótulo ··· valor", como no lançamento rápido do design. */
export function GrupoCampos({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        'flex flex-col divide-y divide-divisoria rounded-2xl bg-fundo px-3.5',
        className,
      )}
    >
      {children}
    </div>
  );
}

type LinhaProps = {
  rotulo: string;
  erro?: string | undefined;
  children: (id: string) => ReactNode;
};

/** Uma linha do grupo: rótulo à esquerda, controle à direita. */
export function Linha({ rotulo, erro, children }: LinhaProps) {
  const id = useId();
  return (
    <div className="flex flex-col py-1">
      <div className="flex min-h-12 items-center justify-between gap-3 text-sm">
        <label htmlFor={id} className="shrink-0 text-secundario">
          {rotulo}
        </label>
        {children(id)}
      </div>
      {erro && (
        <p role="alert" className="pb-1 text-right text-xs text-despesa">
          {erro}
        </p>
      )}
    </div>
  );
}

const classesControle =
  'min-h-11 min-w-0 flex-1 bg-transparent text-right text-base text-texto outline-none placeholder:text-mudo';

/** Input sem borda, alinhado à direita, para usar dentro de <Linha>. */
export function EntradaLinha({ className, ...resto }: ComponentProps<'input'>) {
  return <input className={cx(classesControle, className)} {...resto} />;
}

/** <select> nativo (no iPhone abre a roleta do sistema), para usar dentro de <Linha>. */
export function SelecaoLinha({ className, children, ...resto }: ComponentProps<'select'>) {
  return (
    <select
      className={cx(
        classesControle,
        'cursor-pointer appearance-none [text-align-last:right]',
        className,
      )}
      {...resto}
    >
      {children}
    </select>
  );
}

type InterruptorProps = {
  ligado: boolean;
  aoMudar: (ligado: boolean) => void;
  rotulo: string;
  descricao?: ReactNode;
  disabled?: boolean;
};

/** Interruptor (switch) acessível, com a linha inteira tocável. */
export function Interruptor({ ligado, aoMudar, rotulo, descricao, disabled }: InterruptorProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      disabled={disabled}
      onClick={() => aoMudar(!ligado)}
      className="flex min-h-12 w-full items-center justify-between gap-3 py-1 text-left text-sm disabled:opacity-50"
    >
      <span className="flex flex-col">
        <span>{rotulo}</span>
        {descricao && <span className="text-xs text-secundario">{descricao}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          'relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors',
          ligado ? 'bg-destaque' : 'bg-ativo',
        )}
      >
        <span
          className={cx(
            'absolute top-[2px] size-[27px] rounded-full bg-texto shadow transition-transform',
            ligado ? 'translate-x-[22px]' : 'translate-x-[2px]',
          )}
        />
      </span>
    </button>
  );
}

type EntradaValorLinhaProps = Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'inputMode' | 'defaultValue'
> & {
  valor: number | null;
  aoMudar: (centavos: number | null) => void;
  permitirNegativo?: boolean;
};

/** Valor em reais dentro de <Linha> ("R$ 1.234,56"), entregando centavos inteiros. */
export function EntradaValorLinha({
  valor,
  aoMudar,
  permitirNegativo = false,
  className,
  ...resto
}: EntradaValorLinhaProps) {
  const { texto, onChange } = useCampoValor(valor, aoMudar, permitirNegativo);
  return (
    <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
      <span aria-hidden className="num text-secundario">
        R$
      </span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0,00"
        value={texto}
        onChange={onChange}
        className={cx(classesControle, 'max-w-[14ch] flex-none num', className)}
        {...resto}
      />
    </span>
  );
}
