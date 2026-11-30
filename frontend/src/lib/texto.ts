/** "Alimentação" → "AL". */
export function iniciais(nome: string): string {
  const limpo = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  return limpo.slice(0, 2).toUpperCase();
}
