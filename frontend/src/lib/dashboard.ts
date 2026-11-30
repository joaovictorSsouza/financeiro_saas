import type { Esquemas } from '@/api/cliente';

/** Alertas que dependem da Pluggy (desligada no produto): não aparecem no app. */
const ALERTAS_DA_PLUGGY = new Set([
  'conexao_com_problema',
  'consentimento_vencendo',
  'pluggy_segredo_vencendo',
  'pluggy_segredo_expirado',
]);

export function alertasVisiveis(alertas: readonly Esquemas['Alerta'][]): Esquemas['Alerta'][] {
  return alertas.filter((a) => !ALERTAS_DA_PLUGGY.has(a.tipo));
}

/**
 * Texto da comparação com o mês anterior: "igual a outubro", "8% menos que outubro",
 * "12% mais que outubro", "outubro sem registros".
 */
export function textoComparacao(
  comparacao: Esquemas['Comparacao'],
  nomeMesAnterior: string,
): string {
  const mes = nomeMesAnterior.toLowerCase();
  if (comparacao.percentual === null) {
    return comparacao.anterior === 0 ? `${mes} sem registros` : `igual a ${mes}`;
  }
  const arredondado = Math.round(Math.abs(comparacao.percentual));
  if (arredondado === 0) return `igual a ${mes}`;
  return `${arredondado}% ${comparacao.diferenca < 0 ? 'menos' : 'mais'} que ${mes}`;
}

/** Cor da barra de orçamento: estourado (despesa), quase lá (alerta) ou a cor da categoria. */
export function corDoOrcamento(percentual: number, corCategoria: string): string {
  if (percentual >= 100) return '#FF8A6B';
  if (percentual >= 85) return '#F3C96B';
  return corCategoria;
}
