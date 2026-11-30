import { List } from 'lucide-react';

import { useMes } from '@/estado/useMes';
import { rotuloMes } from '@/lib/mes';
import { Cabecalho } from '@/ui/Cabecalho';
import { Vazio } from '@/ui/Estados';

export function Transacoes() {
  const { mes } = useMes();
  return (
    <>
      <Cabecalho
        titulo="Transações"
        direita={<span className="text-xs text-secundario">{rotuloMes(mes)}</span>}
      />
      <Vazio
        icone={<List className="size-6" />}
        titulo="Nenhuma transação por aqui"
        descricao="Seus gastos e receitas do mês, agrupados por dia, aparecem aqui."
      />
    </>
  );
}
