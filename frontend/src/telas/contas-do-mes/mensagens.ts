import type { AcaoRecorrencia } from './FormRecorrencia';

export const MENSAGENS_RECORRENCIA: Record<AcaoRecorrencia, string> = {
  criada: 'Cadastrada. Ela já aparece nas contas do mês.',
  salva: 'Alterações salvas.',
  desativada: 'Desativada. As previsões futuras foram removidas.',
  reativada: 'Reativada.',
};
