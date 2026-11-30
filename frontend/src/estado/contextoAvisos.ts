import { createContext, use } from 'react';

export type Aviso = {
  mensagem: string;
  /** Segunda linha, discreta (ex.: o orçamento que passou de 80% ou de 100%). */
  detalhe?: { texto: string; tom: 'alerta' | 'despesa' } | undefined;
  tom?: 'normal' | 'erro';
  acao?: { rotulo: string; aoTocar: () => void };
  /** Em ms; padrão 4 s (com ação: 8 s). */
  duracao?: number;
};

export const ContextoAvisos = createContext<((aviso: Aviso) => void) | null>(null);

/** `avisar({ mensagem })` mostra um aviso rápido acima da barra inferior. */
export function useAvisar() {
  const avisar = use(ContextoAvisos);
  if (!avisar) throw new Error('useAvisar precisa estar dentro de <ProvedorAvisos>.');
  return avisar;
}
