import { CalendarDays } from 'lucide-react';

import { Cabecalho } from '@/ui/Cabecalho';
import { Vazio } from '@/ui/Estados';

export function ContasDoMes() {
  return (
    <>
      <Cabecalho titulo="Contas do mês" />
      <Vazio
        icone={<CalendarDays className="size-6" />}
        titulo="Suas contas fixas aparecem aqui"
        descricao="Aluguel, luz, internet e salário, com o que já foi pago e o que falta pagar."
      />
    </>
  );
}
