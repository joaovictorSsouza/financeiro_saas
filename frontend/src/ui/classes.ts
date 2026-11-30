/**
 * Cabeçalho que fica preso no topo da área de rolagem. O pseudo-elemento cobre as margens
 * laterais, para o que rola por baixo (ex.: a faixa de chips) não aparecer dos lados.
 */
export const classesCabecalhoFixo =
  "sticky top-0 z-10 bg-fundo before:absolute before:inset-y-0 before:-inset-x-4 before:-z-10 before:bg-fundo before:content-['']";

/** Junta classes ignorando valores falsos. */
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}
