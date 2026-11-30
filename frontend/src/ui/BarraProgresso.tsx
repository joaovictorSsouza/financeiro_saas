import { partesDaBarra } from '@/lib/graficos';

import { cx } from './classes';

type BarraProgressoProps = {
  /** 0 a 100 (acima de 100 a barra fica cheia). */
  percentual: number;
  /** Quanto a mais está previsto (em pontos percentuais): aparece na mesma cor, mais clara. */
  previsto?: number;
  cor?: string;
  rotulo: string;
  fina?: boolean;
};

export function BarraProgresso({
  percentual,
  previsto = 0,
  cor,
  rotulo,
  fina = false,
}: BarraProgressoProps) {
  const { cheio, claro } = partesDaBarra(percentual, previsto);
  const fundo = cor ? { backgroundColor: cor } : {};
  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(cheio)}
      aria-valuetext={
        previsto > 0
          ? `${String(Math.round(percentual))}%, ${String(Math.round(percentual + previsto))}% com o previsto`
          : undefined
      }
      className={cx(
        'flex w-full overflow-hidden rounded-full bg-divisoria',
        fina ? 'h-1.5' : 'h-2',
      )}
    >
      <div
        className={cx('h-full shrink-0 rounded-full', !cor && 'bg-destaque')}
        style={{ width: `${String(cheio)}%`, ...fundo }}
      />
      {claro > 0 && (
        <div
          data-previsto
          className={cx('h-full shrink-0 rounded-r-full opacity-40', !cor && 'bg-destaque')}
          style={{ width: `${String(claro)}%`, ...fundo }}
        />
      )}
    </div>
  );
}
