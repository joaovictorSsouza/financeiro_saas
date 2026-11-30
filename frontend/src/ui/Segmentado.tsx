import { cx } from './classes';

export type OpcaoSegmentado<T extends string> = {
  valor: T;
  rotulo: string;
  /** Cor da opção ativa. Padrão: neutro (cinza). */
  tom?: 'neutro' | 'despesa' | 'destaque';
};

type SegmentadoProps<T extends string> = {
  opcoes: readonly OpcaoSegmentado<T>[];
  valor: T;
  aoMudar: (valor: T) => void;
  rotulo: string;
  fundo?: 'fundo' | 'cartao';
  className?: string;
};

const tonsAtivos = {
  neutro: 'bg-ativo text-texto font-semibold',
  despesa: 'bg-despesa text-fundo font-semibold',
  destaque: 'bg-destaque text-fundo font-semibold',
};

/** Controle segmentado (Gasto/Receita, A pagar/Pagas, Mês/6 meses). */
export function Segmentado<T extends string>({
  opcoes,
  valor,
  aoMudar,
  rotulo,
  fundo = 'cartao',
  className,
}: SegmentadoProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className={cx(
        'grid auto-cols-fr grid-flow-col gap-1 rounded-campo p-1',
        fundo === 'fundo' ? 'bg-fundo' : 'bg-cartao',
        className,
      )}
    >
      {opcoes.map((opcao) => {
        const ativo = opcao.valor === valor;
        return (
          <button
            key={opcao.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            onClick={() => aoMudar(opcao.valor)}
            className={cx(
              'min-h-11 rounded-[10px] px-2 text-sm transition-colors',
              ativo ? tonsAtivos[opcao.tom ?? 'neutro'] : 'text-secundario',
            )}
          >
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}
