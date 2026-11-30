import type { Analises } from '@/api/consultas';

export type CategoriaAnalise = Analises['categorias'][number];
export type Assinatura = Analises['assinaturas'][number];

/** "−22%", "+9%", "0%" ou "novo" (sem gasto no período anterior). */
export function textoVariacao(percentual: number | null): string {
  if (percentual === null) return 'novo';
  const inteiro = Math.round(percentual);
  if (inteiro === 0) return '0%';
  return `${inteiro < 0 ? '−' : '+'}${String(Math.abs(inteiro))}%`;
}

/** Gastar menos é bom (destaque); gastar mais, despesa; igual ou novo, neutro. */
export function tomVariacao(percentual: number | null): 'destaque' | 'despesa' | 'neutro' {
  if (percentual === null) return 'neutro';
  const inteiro = Math.round(percentual);
  if (inteiro === 0) return 'neutro';
  return inteiro < 0 ? 'destaque' : 'despesa';
}

/** Largura da barra (0 a 100) proporcional à maior categoria do período. */
export function larguraRelativa(valor: number, maior: number): number {
  if (maior <= 0 || valor <= 0) return 0;
  return Math.max(2, Math.round((valor * 100) / maior));
}

/** Divide a frase do resumo para realçar o trecho `destaque` (ex.: "R$ 535 a menos"). */
export function partesDaFrase(texto: string, destaque: string): [string, string, string] {
  const inicio = destaque ? texto.indexOf(destaque) : -1;
  if (inicio < 0) return [texto, '', ''];
  return [texto.slice(0, inicio), destaque, texto.slice(inicio + destaque.length)];
}
