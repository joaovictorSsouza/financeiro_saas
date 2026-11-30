/**
 * Dinheiro no app: sempre centavos inteiros (como na API). Nada de float para somar ou
 * converter: a formatação e a leitura do que o usuário digita são feitas com inteiros e
 * strings.
 */

const NBSP = '\u00a0';
const MENOS = '\u2212'; // sinal de menos tipográfico, como no design

const formatoInteiro = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 0,
  useGrouping: true,
});

export type OpcoesFormato = {
  /** "auto": só mostra "−" se negativo. "sempre": "+" ou "−". "nunca": valor absoluto. */
  sinal?: 'auto' | 'sempre' | 'nunca';
  /** Omite ",00" quando o valor é inteiro em reais (ex.: cartões do dashboard). */
  compacto?: boolean;
  /** Sem o "R$". */
  semMoeda?: boolean;
};

function garantirInteiro(centavos: number): void {
  if (!Number.isSafeInteger(centavos)) {
    throw new RangeError(`Valor em centavos inválido: ${String(centavos)}`);
  }
}

/** 123456 → "R$ 1.234,56" (com espaço não separável). */
export function formatarCentavos(centavos: number, opcoes: OpcoesFormato = {}): string {
  garantirInteiro(centavos);
  const { sinal = 'auto', compacto = false, semMoeda = false } = opcoes;
  const negativo = centavos < 0;
  const absoluto = Math.abs(centavos);
  const reais = Math.trunc(absoluto / 100);
  const resto = absoluto % 100;

  let numero = formatoInteiro.format(reais);
  if (!(compacto && resto === 0)) {
    numero += ',' + String(resto).padStart(2, '0');
  }
  const corpo = semMoeda ? numero : `R$${NBSP}${numero}`;

  if (sinal === 'nunca' || centavos === 0) return corpo;
  if (negativo) return `${MENOS}${NBSP}${corpo}`;
  return sinal === 'sempre' ? `+${NBSP}${corpo}` : corpo;
}

/** Soma inteira com checagem de estouro (Number.MAX_SAFE_INTEGER). */
export function somarCentavos(valores: readonly number[]): number {
  let total = 0;
  for (const valor of valores) {
    garantirInteiro(valor);
    total += valor;
    garantirInteiro(total);
  }
  return total;
}

/**
 * Lê o que o usuário digitou ("1.234,56", "32,5", "32.50", "R$ 10") e devolve centavos.
 * Devolve `null` se não for um valor válido. Não usa float.
 */
export function lerValor(texto: string): number | null {
  let limpo = texto.replace(/R\$|\s| /g, '');
  if (limpo === '') return null;

  let inteiro: string;
  let fracao = '';
  if (limpo.includes(',')) {
    // pt-BR: "." é milhar e "," é decimal.
    limpo = limpo.replace(/\./g, '');
    const partes = limpo.split(',');
    if (partes.length !== 2) return null;
    inteiro = partes[0] ?? '';
    fracao = partes[1] ?? '';
  } else if (/^\d+\.\d{1,2}$/.test(limpo)) {
    // Teclado com ponto decimal ("32.50").
    [inteiro = '', fracao = ''] = limpo.split('.');
  } else {
    inteiro = limpo.replace(/\./g, '');
  }

  if (inteiro === '') inteiro = '0';
  if (!/^\d+$/.test(inteiro) || !/^\d{0,2}$/.test(fracao)) return null;

  const centavos = Number(inteiro) * 100 + Number(fracao.padEnd(2, '0'));
  return Number.isSafeInteger(centavos) ? centavos : null;
}

/**
 * Máscara do campo de valor enquanto o usuário digita: mantém só dígitos e uma vírgula,
 * no máximo 2 casas decimais, e agrupa o milhar. "123456" → "123.456"; "1234,5" → "1.234,5".
 */
export function mascararValor(texto: string): string {
  // Os pontos são o agrupamento de milhar que a própria máscara insere, e são descartados.
  // Exceção: um "." recém-digitado no fim (teclado com ponto decimal) vira a vírgula.
  const normalizado =
    texto.endsWith('.') && !texto.includes(',')
      ? texto.slice(0, -1).replace(/\./g, '') + ','
      : texto.replace(/\./g, '');
  const apenas = normalizado.replace(/[^\d,]/g, '');
  const indice = apenas.indexOf(',');
  let inteiro = indice === -1 ? apenas : apenas.slice(0, indice);
  const fracao =
    indice === -1
      ? null
      : apenas
          .slice(indice + 1)
          .replace(/,/g, '')
          .slice(0, 2);

  inteiro = inteiro.replace(/^0+(?=\d)/, '');
  if (inteiro.length > 13) inteiro = inteiro.slice(0, 13);
  if (inteiro === '' && fracao !== null) inteiro = '0';

  const agrupado = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fracao === null ? agrupado : `${agrupado},${fracao}`;
}

/** Centavos → texto para o campo de valor ("1.234,56"; "" para null). */
export function centavosParaCampo(centavos: number | null): string {
  if (centavos === null) return '';
  return formatarCentavos(centavos, { semMoeda: true, sinal: 'nunca' });
}
