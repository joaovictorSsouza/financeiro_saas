import { createContext } from 'react';

import type { Mes } from '@/lib/mes';

export type ContextoMes = { mes: Mes; definirMes: (mes: Mes) => void };

export const ContextoMesSelecionado = createContext<ContextoMes | null>(null);
