/**
 * Escolhe o tamanho de fonte de um valor pelo número de caracteres, para números grandes
 * (ex.: "−R$ 1.234.567,89") caberem na largura do iPhone sem estourar a tela.
 *
 * `faixas` vai do maior tamanho para o menor: a primeira cujo limite comporta o texto
 * vence; acima de todos os limites, vale `menor`. As classes são literais (o Tailwind só
 * gera as que encontra escritas no código).
 */
export function tamanhoPorComprimento(
  texto: string,
  faixas: readonly (readonly [maxCaracteres: number, classe: string])[],
  menor: string,
): string {
  return faixas.find(([max]) => texto.length <= max)?.[1] ?? menor;
}
