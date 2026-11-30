import type { Regra } from '@/api/consultas';

export type OperadorRegra = NonNullable<Regra['operador']>;

export const ROTULO_OPERADOR: Record<OperadorRegra, string> = {
  contem: 'Contém',
  comeca_com: 'Começa com',
  igual: 'É igual a',
};

/** Ordem em que as regras valem: maior prioridade primeiro; no empate, a mais antiga. */
export function ordenarRegras(regras: readonly Regra[]): Regra[] {
  return [...regras].sort(
    (a, b) => (b.prioridade ?? 0) - (a.prioridade ?? 0) || a.criado_em.localeCompare(b.criado_em),
  );
}

/** A lista com a regra da posição `de` movida uma casa para cima (-1) ou para baixo (+1). */
export function moverRegra(regras: readonly Regra[], de: number, sentido: -1 | 1): Regra[] {
  const para = de + sentido;
  if (para < 0 || para >= regras.length) return [...regras];
  const nova = [...regras];
  const [movida] = nova.splice(de, 1);
  if (movida) nova.splice(para, 0, movida);
  return nova;
}

/** Prioridade de uma regra nova: acima de todas (vale primeiro). */
export function prioridadeDaNova(regras: readonly Regra[]): number {
  return Math.max(0, ...regras.map((r) => r.prioridade ?? 0)) + 1;
}

/** "Pegaria 12 transações (8 mudariam de categoria)". */
export function textoPrevia(total: number, mudariam: number | null): string {
  if (total === 0) return 'Não pegaria nenhuma transação existente.';
  const base = `Pegaria ${String(total)} ${total === 1 ? 'transação' : 'transações'}`;
  if (mudariam === null || mudariam === total) return `${base}.`;
  if (mudariam === 0) return `${base}, que já estão nesta categoria.`;
  return `${base} (${String(mudariam)} ${mudariam === 1 ? 'mudaria' : 'mudariam'} de categoria).`;
}
