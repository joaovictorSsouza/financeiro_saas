import { ChartColumn } from 'lucide-react';

import { Cabecalho } from '@/ui/Cabecalho';
import { Vazio } from '@/ui/Estados';

export function Analises() {
  return (
    <>
      <Cabecalho titulo="Análises" />
      <Vazio
        icone={<ChartColumn className="size-6" />}
        titulo="Em breve"
        descricao="Comparações entre meses, orçamentos e assinaturas chegam numa próxima versão."
      />
    </>
  );
}
