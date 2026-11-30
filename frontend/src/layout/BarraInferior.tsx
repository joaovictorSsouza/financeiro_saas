import { CalendarDays, ChartColumn, House, List, Plus, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';

import { cx } from '@/ui/classes';

type Aba = { para: string; rotulo: string; Icone: LucideIcon; fim?: boolean };

const ESQUERDA: Aba[] = [
  { para: '/', rotulo: 'Início', Icone: House, fim: true },
  { para: '/transacoes', rotulo: 'Transações', Icone: List },
];
const DIREITA: Aba[] = [
  { para: '/contas', rotulo: 'Contas', Icone: CalendarDays },
  { para: '/analises', rotulo: 'Análises', Icone: ChartColumn },
];

function ItemAba({ para, rotulo, Icone, fim }: Aba) {
  return (
    <NavLink
      to={para}
      end={fim}
      className={({ isActive }) =>
        cx(
          'flex min-h-11 flex-col items-center justify-center gap-1 text-[10px]',
          isActive ? 'text-destaque' : 'text-secundario',
        )
      }
    >
      <Icone aria-hidden className="size-[22px]" strokeWidth={1.8} />
      {rotulo}
    </NavLink>
  );
}

export function BarraInferior() {
  return (
    <nav
      aria-label="Navegação principal"
      // Fora da área de rolagem (TelaRolavel): não se mexe ao rolar. Some com o teclado aberto,
      // como nos apps nativos, para não ficar por cima do campo.
      className="grid shrink-0 grid-cols-5 items-center border-t border-divisoria bg-cartao px-3 pt-2.5 pb-safe teclado:hidden"
    >
      {ESQUERDA.map((aba) => (
        <ItemAba key={aba.para} {...aba} />
      ))}
      <NavLink
        to="/lancamento"
        aria-label="Novo lançamento"
        className="flex size-[52px] items-center justify-center justify-self-center rounded-full bg-destaque text-fundo hover:bg-destaque-claro"
      >
        <Plus aria-hidden className="size-6" strokeWidth={2.4} />
      </NavLink>
      {DIREITA.map((aba) => (
        <ItemAba key={aba.para} {...aba} />
      ))}
    </nav>
  );
}
