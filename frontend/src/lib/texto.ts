/** Sem acentos, minúsculas e sem espaços nas pontas (como `services/texto.normalizar`). */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/** "Alimentação" → "AL". */
export function iniciais(nome: string): string {
  return normalizar(nome).slice(0, 2).toUpperCase();
}
