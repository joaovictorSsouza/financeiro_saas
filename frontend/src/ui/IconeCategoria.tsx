import { createElement } from 'react';
import type { LucideProps } from 'lucide-react';

import { iconeDaCategoria } from './iconesCategoria';

/** Ícone de uma categoria (pelo nome, como no design; senão pelo `icone` da API). */
export function IconeCategoria({
  nome,
  icone,
  ...props
}: LucideProps & { nome: string; icone?: string | undefined }) {
  return createElement(iconeDaCategoria(nome, icone), props);
}
