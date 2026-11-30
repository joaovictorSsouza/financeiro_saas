import { cx } from './classes';

type BarraProgressoProps = {
  /** 0 a 100 (acima de 100 a barra fica cheia). */
  percentual: number;
  cor?: string;
  rotulo: string;
  fina?: boolean;
};

export function BarraProgresso({ percentual, cor, rotulo, fina = false }: BarraProgressoProps) {
  const largura = Math.max(0, Math.min(100, percentual));
  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(largura)}
      className={cx('w-full rounded-full bg-divisoria', fina ? 'h-1.5' : 'h-2')}
    >
      <div
        className={cx('h-full rounded-full', !cor && 'bg-destaque')}
        style={{ width: `${largura}%`, ...(cor ? { backgroundColor: cor } : {}) }}
      />
    </div>
  );
}
