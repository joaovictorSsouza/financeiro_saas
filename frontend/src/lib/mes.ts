/**
 * Mês de referência no formato da API: "AAAA-MM" (a API recebe `?mes=AAAA-MM`).
 * Toda a aritmética é feita com inteiros (ano * 12 + mês), sem Date, para não sofrer com
 * fuso horário nem com meses de tamanhos diferentes.
 */

export type Mes = `${number}-${number}`;

const NOMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

const PADRAO = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function ehMes(valor: unknown): valor is Mes {
  return typeof valor === 'string' && PADRAO.test(valor);
}

export function partesDoMes(mes: Mes): { ano: number; mes: number } {
  const [ano = '', numero = ''] = mes.split('-');
  return { ano: Number(ano), mes: Number(numero) };
}

export function montarMes(ano: number, numero: number): Mes {
  return `${String(ano).padStart(4, '0')}-${String(numero).padStart(2, '0')}` as Mes;
}

/** Mês corrente no fuso do aparelho (o mesmo do usuário). */
export function mesAtual(hoje: Date = new Date()): Mes {
  return montarMes(hoje.getFullYear(), hoje.getMonth() + 1);
}

export function somarMeses(mes: Mes, quantidade: number): Mes {
  const { ano, mes: numero } = partesDoMes(mes);
  const indice = ano * 12 + (numero - 1) + quantidade;
  return montarMes(Math.floor(indice / 12), (((indice % 12) + 12) % 12) + 1);
}

/** Diferença em meses (b − a). */
export function diferencaEmMeses(a: Mes, b: Mes): number {
  const pa = partesDoMes(a);
  const pb = partesDoMes(b);
  return pb.ano * 12 + pb.mes - (pa.ano * 12 + pa.mes);
}

export function nomeDoMes(numero: number): string {
  const nome = NOMES[numero - 1];
  if (!nome) throw new RangeError(`Mês inválido: ${numero}`);
  return nome;
}

/** "2026-11" → "Novembro 2026". */
export function rotuloMes(mes: Mes): string {
  const { ano, mes: numero } = partesDoMes(mes);
  return `${nomeDoMes(numero)} ${ano}`;
}

/** "2026-11" → "nov". */
export function rotuloMesCurto(mes: Mes): string {
  return nomeDoMes(partesDoMes(mes).mes).slice(0, 3).toLowerCase();
}

/** Mês de uma data "AAAA-MM-DD". */
export function mesDaData(data: string): Mes {
  const mes = data.slice(0, 7);
  if (!ehMes(mes)) throw new RangeError(`Data inválida: ${data}`);
  return mes;
}
