import { LayoutDashboard, Settings } from 'lucide-react';
import { Link } from 'react-router';

import { useMe } from '@/api/consultas';
import { saudacao } from '@/lib/datas';
import { MesSeletor } from '@/ui/MesSeletor';
import { Vazio } from '@/ui/Estados';

export function Inicio() {
  const { data: eu } = useMe();
  const primeiroNome = eu?.nome?.trim().split(/\s+/)[0];

  return (
    <>
      <header className="flex items-center justify-between px-1">
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] text-secundario">
            {saudacao()}
            {primeiroNome ? `, ${primeiroNome}` : ''}
          </span>
          <MesSeletor />
        </div>
        <Link
          to="/ajustes"
          aria-label="Ajustes e minhas contas"
          className="inline-flex size-11 items-center justify-center rounded-full bg-cartao text-texto"
        >
          <Settings aria-hidden className="size-5" strokeWidth={1.8} />
        </Link>
      </header>
      <Vazio
        icone={<LayoutDashboard className="size-6" />}
        titulo="Seu painel vem aí"
        descricao="Saldo previsto, gastos por categoria e próximas contas aparecem aqui."
      />
    </>
  );
}
