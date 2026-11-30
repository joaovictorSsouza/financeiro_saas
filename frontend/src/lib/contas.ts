import type { Conta } from '@/api/consultas';

export type TipoConta = NonNullable<Conta['tipo']>;

export const ROTULO_TIPO_CONTA: Record<TipoConta, string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  cartao_credito: 'Cartão de crédito',
  carteira: 'Carteira',
  outro: 'Outra',
};

export const NOME_PADRAO_CONTA: Record<TipoConta, string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  cartao_credito: 'Cartão de crédito',
  carteira: 'Carteira',
  outro: 'Outra conta',
};

/** Tipos oferecidos nas contas manuais, na ordem da tela. */
export const TIPOS_CONTA: TipoConta[] = [
  'corrente',
  'poupanca',
  'cartao_credito',
  'carteira',
  'outro',
];

export function ehCartao(conta: Pick<Conta, 'tipo'>): boolean {
  return conta.tipo === 'cartao_credito';
}

/**
 * Cartão manual: cada gasto é uma saída, então o saldo fica negativo conforme a fatura
 * cresce. A fatura em aberto é o oposto do saldo (nunca negativa).
 */
export function faturaDoCartao(saldoCentavos: number): number {
  return saldoCentavos < 0 ? -saldoCentavos : 0;
}

/** Limite disponível = limite + saldo (o saldo é negativo quando há fatura). */
export function limiteDisponivel(
  conta: Pick<Conta, 'limite_centavos' | 'saldo_centavos'>,
): number | null {
  if (conta.limite_centavos === null || conta.limite_centavos === undefined) return null;
  return conta.limite_centavos + (conta.saldo_centavos ?? 0);
}

/** Fatura informada pelo usuário (positiva) → saldo da conta-cartão (negativo). */
export function saldoDoCartao(faturaCentavos: number): number {
  return faturaCentavos === 0 ? 0 : -faturaCentavos;
}

export function contasAtivas(contas: readonly Conta[]): Conta[] {
  return contas.filter((c) => c.ativa !== false);
}

const CHAVE_ULTIMA_CONTA = 'financeiro.ultima-conta';

/** Conta usada no último lançamento (padrão do próximo). */
export function lerUltimaConta(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMA_CONTA);
  } catch {
    return null;
  }
}

export function gravarUltimaConta(id: string): void {
  try {
    localStorage.setItem(CHAVE_ULTIMA_CONTA, id);
  } catch {
    // ignora
  }
}

/** Conta padrão para um lançamento: a última usada (se ainda ativa) ou a primeira ativa. */
export function contaPadrao(
  contas: readonly Conta[],
  preferida?: string | null,
): string | undefined {
  const ativas = contasAtivas(contas);
  const escolhida = preferida ?? lerUltimaConta();
  return (ativas.find((c) => c.id === escolhida) ?? ativas.find((c) => !ehCartao(c)) ?? ativas[0])
    ?.id;
}
