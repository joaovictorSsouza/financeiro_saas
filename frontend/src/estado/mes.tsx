import { useCallback, useMemo, useState, type ReactNode } from 'react';

import { ehMes, mesAtual, type Mes } from '@/lib/mes';

import { ContextoMesSelecionado } from './contextoMes';

const CHAVE = 'financeiro.mes';

function mesInicial(): Mes {
  try {
    const salvo = sessionStorage.getItem(CHAVE);
    if (ehMes(salvo)) return salvo;
  } catch {
    // sessionStorage indisponível
  }
  return mesAtual();
}

/**
 * Mês selecionado, compartilhado entre as telas. Fica no sessionStorage: sobrevive à troca
 * de aba e ao recarregar, mas ao abrir o app de novo volta para o mês corrente.
 */
export function ProvedorMes({ children }: { children: ReactNode }) {
  const [mes, setMes] = useState<Mes>(mesInicial);

  const definirMes = useCallback((novo: Mes) => {
    setMes(novo);
    try {
      sessionStorage.setItem(CHAVE, novo);
    } catch {
      // ignora
    }
  }, []);

  const valor = useMemo(() => ({ mes, definirMes }), [mes, definirMes]);
  return <ContextoMesSelecionado value={valor}>{children}</ContextoMesSelecionado>;
}
