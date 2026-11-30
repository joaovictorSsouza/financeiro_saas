/**
 * Geometria dos gráficos em SVG próprio (sem biblioteca). Os valores de dinheiro chegam em
 * centavos inteiros; aqui só se calculam proporções para desenhar (nunca para somar dinheiro).
 */

export type Fatia<T> = { item: T; valor: number; inicio: number; comprimento: number };

/**
 * Fatias de uma rosca desenhada com `stroke-dasharray` num círculo de circunferência
 * `circunferencia`. `lacuna` é o espaço entre fatias (em unidades da circunferência).
 */
export function fatiasDaRosca<T>(
  itens: readonly { item: T; valor: number }[],
  circunferencia: number,
  lacuna = 0,
): Fatia<T>[] {
  const positivos = itens.filter((i) => i.valor > 0);
  const total = positivos.reduce((soma, i) => soma + i.valor, 0);
  if (total === 0) return [];
  const comLacuna = positivos.length > 1 ? lacuna : 0;
  let acumulado = 0;
  return positivos.map(({ item, valor }) => {
    const tamanho = (valor / total) * circunferencia;
    const fatia = {
      item,
      valor,
      inicio: acumulado,
      comprimento: Math.max(tamanho - comLacuna, 0.5),
    };
    acumulado += tamanho;
    return fatia;
  });
}

/** Mantém os `maximo - 1` maiores e junta o resto num item "Outros". */
export function agruparMenores<T extends { total_centavos: number }>(
  itens: readonly T[],
  maximo: number,
  criarOutros: (total: number, juntados: T[]) => T,
): T[] {
  const ordenados = [...itens].sort((a, b) => b.total_centavos - a.total_centavos);
  if (ordenados.length <= maximo) return ordenados;
  const principais = ordenados.slice(0, maximo - 1);
  const resto = ordenados.slice(maximo - 1);
  const total = resto.reduce((soma, i) => soma + i.total_centavos, 0);
  return [...principais, criarOutros(total, resto)];
}

/** Percentual inteiro de `parte` em `total` (0 se total = 0). */
export function percentualInteiro(parte: number, total: number): number {
  return total > 0 ? Math.round((parte * 100) / total) : 0;
}

/** Altura de cada barra (px), proporcional ao maior valor, com um mínimo visível. */
export function alturasDasBarras(
  valores: readonly number[],
  alturaMaxima: number,
  minimo = 4,
): number[] {
  const maior = Math.max(0, ...valores);
  if (maior === 0) return valores.map(() => 0);
  return valores.map((v) => (v > 0 ? Math.max(minimo, Math.round((v / maior) * alturaMaxima)) : 0));
}
