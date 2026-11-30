import { Plus } from 'lucide-react';

import { Cabecalho } from '@/ui/Cabecalho';
import { Vazio } from '@/ui/Estados';

export function Lancamento() {
  return (
    <>
      <Cabecalho titulo="Novo lançamento" voltarPara="/" />
      <Vazio
        icone={<Plus className="size-6" />}
        titulo="Lançamento rápido"
        descricao="Gasto ou receita em dois toques depois de digitar o valor."
      />
    </>
  );
}
