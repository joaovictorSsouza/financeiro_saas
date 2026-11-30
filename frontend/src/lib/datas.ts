/**
 * Datas "AAAA-MM-DD" (como a API devolve `data` e `vencimento`). Nunca use
 * `new Date('2026-11-27')`: isso é meia-noite em UTC, que no Brasil ainda é o dia 26.
 */

const MESES_CURTOS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

const PADRAO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "AAAA-MM-DD" → Date à meia-noite local. */
export function lerData(data: string): Date {
  const casamento = PADRAO.exec(data);
  if (!casamento) throw new RangeError(`Data inválida: ${data}`);
  const [, ano, mes, dia] = casamento;
  const resultado = new Date(Number(ano), Number(mes) - 1, Number(dia));
  if (resultado.getDate() !== Number(dia)) throw new RangeError(`Data inválida: ${data}`);
  return resultado;
}

/** Date → "AAAA-MM-DD" no fuso local. */
export function paraISO(data: Date): string {
  const ano = String(data.getFullYear()).padStart(4, '0');
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

export function hojeISO(agora: Date = new Date()): string {
  return paraISO(agora);
}

/** Dias de `de` até `ate` (positivo se `ate` for depois). */
export function diasEntre(de: string, ate: string): number {
  const um = lerData(de);
  const outro = lerData(ate);
  // Date.UTC evita a hora a mais/a menos de um eventual horário de verão.
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(outro) - utc(um)) / 86_400_000);
}

/** "2026-11-27" → "27 nov". */
export function dataCurta(data: string): string {
  const d = lerData(data);
  return `${d.getDate()} ${MESES_CURTOS[d.getMonth()] ?? ''}`;
}

/** "2026-11-27" → "27/11". */
export function diaMes(data: string): string {
  const d = lerData(data);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Cabeçalho de grupo da lista de transações: "Hoje, 27 nov", "Ontem, 26 nov", "25 nov". */
export function rotuloDia(data: string, hoje: string = hojeISO()): string {
  const diferenca = diasEntre(data, hoje);
  const curta = dataCurta(data);
  if (diferenca === 0) return `Hoje, ${curta}`;
  if (diferenca === 1) return `Ontem, ${curta}`;
  const ano = lerData(data).getFullYear();
  return ano === lerData(hoje).getFullYear() ? curta : `${curta} ${ano}`;
}

/** Prazo de um vencimento: "venceu há 2 dias", "vence hoje", "vence amanhã", "em 3 dias". */
export function prazoVencimento(vencimento: string, hoje: string = hojeISO()): string {
  const dias = diasEntre(hoje, vencimento);
  if (dias < -1) return `venceu há ${-dias} dias`;
  if (dias === -1) return 'venceu ontem';
  if (dias === 0) return 'vence hoje';
  if (dias === 1) return 'vence amanhã';
  return `em ${dias} dias`;
}

/** Saudação pela hora local. */
export function saudacao(agora: Date = new Date()): string {
  const hora = agora.getHours();
  if (hora < 5) return 'Boa noite';
  if (hora < 12) return 'Bom dia';
  if (hora < 18) return 'Boa tarde';
  return 'Boa noite';
}
