import { cx } from './classes';

export type VarianteBotao = 'primario' | 'secundario' | 'fantasma' | 'perigo' | 'tracejado';
export type TamanhoBotao = 'grande' | 'normal';

const variantes: Record<VarianteBotao, string> = {
  primario: 'bg-destaque text-fundo hover:bg-destaque-claro',
  secundario: 'bg-elevado text-texto hover:bg-ativo',
  fantasma: 'text-destaque hover:text-destaque-claro',
  perigo: 'bg-despesa text-fundo',
  tracejado: 'border-[1.5px] border-dashed border-borda-forte text-texto',
};

const tamanhos: Record<TamanhoBotao, string> = {
  grande: 'h-[54px] rounded-2xl px-5 text-base',
  normal: 'min-h-11 rounded-campo px-4 text-[15px]',
};

export function classesBotao(
  variante: VarianteBotao = 'primario',
  tamanho: TamanhoBotao = 'grande',
  larguraTotal = false,
): string {
  return cx(
    'inline-flex items-center justify-center gap-2 font-semibold transition-colors select-none',
    'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-50',
    variantes[variante],
    tamanhos[tamanho],
    larguraTotal && 'w-full',
  );
}
