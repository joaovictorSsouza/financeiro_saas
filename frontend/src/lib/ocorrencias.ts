import type { Ocorrencia } from '@/api/consultas';

import { somarCentavos } from './dinheiro';
import { percentualInteiro } from './graficos';

/** Quitada: paga, ou agendada (quitada por um lançamento com data futura). */
export const ehPaga = (o: Pick<Ocorrencia, 'status'>) =>
  o.status === 'paga' || o.status === 'agendada';
export const ehAgendada = (o: Pick<Ocorrencia, 'status'>) => o.status === 'agendada';
export const ehAtrasada = (o: Pick<Ocorrencia, 'status'>) => o.status === 'atrasada';

export type ResumoContasDoMes = {
  /** Contas a pagar (tipo "conta"): a pagar primeiro as atrasadas, depois por vencimento. */
  aPagar: Ocorrencia[];
  /** Contas já pagas, da paga mais recente para a mais antiga. */
  pagas: Ocorrencia[];
  receitas: Ocorrencia[];
  quantidade: number;
  totalCentavos: number;
  pagoCentavos: number;
  aPagarCentavos: number;
  percentualPago: number;
  atrasadas: number;
};

export function resumirContasDoMes(ocorrencias: readonly Ocorrencia[]): ResumoContasDoMes {
  const contas = ocorrencias.filter((o) => o.tipo !== 'receita');
  const receitas = ocorrencias
    .filter((o) => o.tipo === 'receita')
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const aPagar = contas
    .filter((o) => !ehPaga(o))
    .sort(
      (a, b) =>
        Number(ehAtrasada(b)) - Number(ehAtrasada(a)) || a.vencimento.localeCompare(b.vencimento),
    );
  const pagas = contas
    .filter(ehPaga)
    .sort((a, b) => (b.paga_em ?? b.vencimento).localeCompare(a.paga_em ?? a.vencimento));
  const totalCentavos = somarCentavos(contas.map((o) => o.valor_centavos));
  const pagoCentavos = somarCentavos(pagas.map((o) => o.valor_centavos));
  return {
    aPagar,
    pagas,
    receitas,
    quantidade: contas.length,
    totalCentavos,
    pagoCentavos,
    aPagarCentavos: totalCentavos - pagoCentavos,
    percentualPago: percentualInteiro(pagoCentavos, totalCentavos),
    atrasadas: aPagar.filter(ehAtrasada).length,
  };
}
