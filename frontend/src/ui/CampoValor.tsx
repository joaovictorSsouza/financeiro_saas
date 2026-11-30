import { useId, useState, type ComponentProps } from 'react';

import { centavosParaCampo, lerValor, mascararValor } from '@/lib/dinheiro';

import { cx } from './classes';

type CampoValorProps = Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'inputMode' | 'defaultValue'
> & {
  /** Valor em centavos (inteiro) ou `null` quando vazio. */
  valor: number | null;
  aoMudar: (centavos: number | null) => void;
  rotulo?: string;
  erro?: string | undefined;
  tom?: 'normal' | 'despesa' | 'receita';
};

const tons = {
  normal: 'text-texto',
  despesa: 'text-despesa',
  receita: 'text-destaque',
};

/**
 * Campo de valor em reais, grande e centralizado (lançamento rápido). Abre o teclado
 * numérico do iPhone (`inputmode="decimal"`) e entrega sempre centavos inteiros.
 */
export function CampoValor({
  valor,
  aoMudar,
  rotulo = 'Valor',
  erro,
  tom = 'normal',
  id,
  className,
  ...resto
}: CampoValorProps) {
  const automatico = useId();
  const idCampo = id ?? automatico;
  const [texto, setTexto] = useState(() => centavosParaCampo(valor));
  const [ultimoValor, setUltimoValor] = useState(valor);

  // O valor mudou por fora (ex.: formulário resetado): reflete no texto.
  if (valor !== ultimoValor) {
    setUltimoValor(valor);
    if (valor !== lerValor(texto)) setTexto(centavosParaCampo(valor));
  }

  return (
    <div className={cx('flex flex-col items-center gap-1.5 py-2.5', className)}>
      <label htmlFor={idCampo} className="text-xs text-secundario">
        {rotulo}
      </label>
      <div className={cx('flex items-baseline gap-2 num font-bold tracking-tight', tons[tom])}>
        <span aria-hidden className="text-[28px]">
          R$
        </span>
        <input
          id={idCampo}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="0,00"
          value={texto}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${idCampo}-erro` : undefined}
          onChange={(evento) => {
            const mascarado = mascararValor(evento.target.value);
            const centavos = lerValor(mascarado);
            setTexto(mascarado);
            setUltimoValor(centavos);
            aoMudar(centavos);
          }}
          className="field-sizing-content max-w-[11ch] min-w-[4ch] bg-transparent text-[52px] leading-none outline-none placeholder:text-mudo"
          {...resto}
        />
      </div>
      {erro && (
        <p id={`${idCampo}-erro`} className="text-xs text-despesa">
          {erro}
        </p>
      )}
    </div>
  );
}
