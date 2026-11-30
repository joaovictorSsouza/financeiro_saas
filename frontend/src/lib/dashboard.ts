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

export type FaixaOrcamento = 'normal' | 'alerta' | 'estourado';

/** Faixa do orçamento pelo gasto realizado: a partir de 80% alerta, de 100% estourado. */
export function faixaDoOrcamento(percentual: number): FaixaOrcamento {
  if (percentual >= 100) return 'estourado';
  if (percentual >= 80) return 'alerta';
  return 'normal';
}

/** Cor da barra de orçamento: estourado (despesa), alerta ou a cor da categoria. */
export function corDoOrcamento(percentual: number, corCategoria: string): string {
  const faixa = faixaDoOrcamento(percentual);
  if (faixa === 'estourado') return '#FF8A6B';
  if (faixa === 'alerta') return '#F3C96B';
  return corCategoria;
}

export type LinhaDetalhamento = {
  chave: string;
  rotulo: string;
  /** Com sinal: positivo soma, negativo subtrai. */
  valor: number;
  /** Atrasadas de meses anteriores: aparecem destacadas. */
  destaque?: boolean;
};

/**
 * As linhas do "Quanto vou ter no fim do mês", na ordem: saldo no início, receitas,
 * contas e gastos, faturas, atrasadas de meses anteriores e outros movimentos (os três
 * últimos só quando há valor). A soma das linhas é o `saldo_fim`.
 */
export function linhasDoDetalhamento(d: Esquemas['DetalhamentoFimDoMes']): LinhaDetalhamento[] {
  const real = d.tipo === 'real';
  const linhas: LinhaDetalhamento[] = [
    {
      chave: 'inicio',
      rotulo: `Saldo no início do mês${real ? '' : ' (previsto)'}`,
      valor: d.saldo_inicio,
    },
    { chave: 'receitas', rotulo: 'Receitas do mês', valor: d.receitas },
    { chave: 'contas', rotulo: 'Contas e gastos do mês', valor: -d.contas_e_gastos },
    { chave: 'faturas', rotulo: 'Faturas do cartão', valor: -d.faturas },
  ];
  if (d.atrasadas_receitas) {
    linhas.push({
      chave: 'atrasadas-receitas',
      rotulo: 'Receitas atrasadas de meses anteriores',
      valor: d.atrasadas_receitas,
      destaque: true,
    });
  }
  if (d.atrasadas_contas) {
    linhas.push({
      chave: 'atrasadas-contas',
      rotulo: 'Contas atrasadas de meses anteriores',
      valor: -d.atrasadas_contas,
      destaque: true,
    });
  }
  if (d.outros) {
    linhas.push({ chave: 'outros', rotulo: 'Outros movimentos', valor: d.outros });
  }
  return linhas;
}

/** O selo do card: "Tudo pago" só sem nada previsto a pagar até o fim do mês. */
export function seloDoFimDoMes(d: Esquemas['DetalhamentoFimDoMes']): string {
  if (d.tipo === 'real') return 'Saldo real';
  return d.a_pagar === 0 ? 'Tudo pago' : 'a pagar';
}

/** A linha discreta do aviso de sucesso do lançamento quando a categoria passou de 80% ou de
 * 100% do orçamento do mês. */
export function detalheDoAlertaDeOrcamento(
  alerta: Esquemas['AlertaOrcamento'] | null | undefined,
): { texto: string; tom: 'alerta' | 'despesa' } | undefined {
  if (!alerta || alerta.faixa === 'normal') return undefined;
  const pct = Math.round(alerta.percentual);
  return alerta.faixa === 'estourado'
    ? { texto: `${alerta.nome} passou do orçamento do mês (${String(pct)}%).`, tom: 'despesa' }
    : { texto: `${alerta.nome} chegou a ${String(pct)}% do orçamento do mês.`, tom: 'alerta' };
}
