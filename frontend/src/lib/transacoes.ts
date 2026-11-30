import type { Transacao } from '@/api/consultas';

import { somarCentavos } from './dinheiro';

/** Efeito no total: entrada soma, saída subtrai. Ignoradas não contam. */
export function efeitoNoTotal(t: Pick<Transacao, 'tipo' | 'valor_centavos' | 'ignorada'>): number {
  if (t.ignorada) return 0;
  return t.tipo === 'entrada' ? t.valor_centavos : -t.valor_centavos;
}

export type GrupoDoDia = { data: string; total: number; transacoes: Transacao[] };

/** Agrupa por dia (na ordem em que vieram: a API já ordena da mais recente). */
export function agruparPorDia(transacoes: readonly Transacao[]): GrupoDoDia[] {
  const grupos: GrupoDoDia[] = [];
  for (const t of transacoes) {
    const ultimo = grupos.at(-1);
    if (ultimo?.data === t.data) ultimo.transacoes.push(t);
    else grupos.push({ data: t.data, total: 0, transacoes: [t] });
  }
  for (const grupo of grupos) {
    grupo.total = somarCentavos(grupo.transacoes.map(efeitoNoTotal));
  }
  return grupos;
}
