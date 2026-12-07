import type { AcaoRecorrencia } from './FormRecorrencia';

export const MENSAGENS_RECORRENCIA: Record<AcaoRecorrencia, string> = {
  criada: 'Cadastrada. Ela já aparece nas contas do mês.',
  salva: 'Alterações salvas.',
  desativada: 'Desativada. As previsões futuras foram removidas.',
  reativada: 'Reativada.',
};

/** "Só marcar" (sem lançar) não mexe no saldo: o disponível sobe (exceção no CLAUDE.md). */
export const AVISO_SO_MARCAR = 'Marcar como paga sem lançar o pagamento não muda o seu saldo.';
