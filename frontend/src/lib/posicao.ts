import type { Esquemas } from '@/api/cliente';

import { contasAtivas, ehCartao } from './contas';
import { formatarCentavos } from './dinheiro';

/**
 * "Quanto posso gastar de verdade" (definições no CLAUDE.md):
 * - Saldo atual: o que está nas contas (sem cartões) hoje.
 * - Comprometido ("Já reservado"): o que já sei que vou pagar e ainda não paguei.
 * - Disponível = saldo atual − comprometido (só no mês atual).
 * - A receber: receitas previstas e entradas agendadas (não entram no disponível).
 * - Fim do mês projetado = disponível + a receber (+ transferências agendadas, quase sempre 0).
 */
export type Posicao = Esquemas['Posicao'];
type Conta = Esquemas['ContaFinanceira'];

export type GrupoPosicao = Esquemas['GrupoEnum'];

export const ROTULO_GRUPO: Record<GrupoPosicao, string> = {
  contas_do_mes: 'Contas do mês',
  atrasadas: 'Atrasadas de meses anteriores',
  gastos_futuros: 'Gastos agendados',
  faturas: 'Faturas do cartão',
  a_receber: 'A receber',
  outros: 'Transferências entre suas contas',
};

/** Disponível negativo: o texto que explica quanto falta. */
export function textoFaltam(disponivel: number | null | undefined): string | null {
  if (disponivel === null || disponivel === undefined || disponivel >= 0) return null;
  return `Faltam ${formatarCentavos(-disponivel)} para cobrir o que você já vai pagar`;
}

/** O selo do card: "Saldo real" (mês passado), "Tudo pago" ou "R$ X a pagar". */
export function seloDaPosicao(p: Posicao): string {
  if (p.tipo === 'passado') return 'Saldo real';
  if (p.comprometido_total === 0) return 'Tudo pago';
  return `${formatarCentavos(p.comprometido_total, { compacto: true })} a pagar`;
}

/** Há alguma conta ativa que não é cartão (onde o dinheiro fica)? */
export function temContaDeCaixa(contas: readonly Conta[]): boolean {
  return contasAtivas(contas).some((c) => !ehCartao(c));
}

/** O lançamento tem data anterior ao último ajuste de saldo da conta: não muda o saldo atual. */
export function anteriorAoAjuste(data: string, conta: Pick<Conta, 'data_ancora'> | undefined) {
  const ancora = conta?.data_ancora;
  return Boolean(ancora && data && data < ancora);
}

export const AVISO_ANTERIOR_AO_AJUSTE =
  'Este lançamento é anterior ao último ajuste de saldo e não altera o saldo atual.';

export type PreviaAjuste = {
  contaAntes: number;
  contaDepois: number;
  /** Só em conta que não é cartão (o cartão não entra no saldo atual). */
  saldoAtualAntes: number | null;
  saldoAtualDepois: number | null;
  disponivelAntes: number | null;
  disponivelDepois: number | null;
};

/**
 * Antes e depois de ajustar o saldo de uma conta para `novoSaldo` (centavos, o saldo da
 * conta: no cartão, negativo). Numa conta de caixa, o saldo atual e o disponível mudam pela
 * mesma diferença; no cartão, só a conta (a fatura muda o comprometido no vencimento).
 */
export function previaDoAjuste(
  conta: Pick<Conta, 'tipo' | 'saldo_centavos'>,
  novoSaldo: number,
  posicao: Pick<Posicao, 'saldo_atual' | 'disponivel'> | undefined,
): PreviaAjuste {
  const antes = conta.saldo_centavos ?? 0;
  const diferenca = novoSaldo - antes;
  const caixa = !ehCartao(conta) && posicao !== undefined;
  const disponivel = caixa ? (posicao.disponivel ?? null) : null;
  return {
    contaAntes: antes,
    contaDepois: novoSaldo,
    saldoAtualAntes: caixa ? posicao.saldo_atual : null,
    saldoAtualDepois: caixa ? posicao.saldo_atual + diferenca : null,
    disponivelAntes: disponivel,
    disponivelDepois: disponivel === null ? null : disponivel + diferenca,
  };
}
