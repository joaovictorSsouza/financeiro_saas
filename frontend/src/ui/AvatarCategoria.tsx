import type { Categoria } from '@/api/consultas';

import { Avatar } from './Avatar';
import { IconeCategoria } from './IconeCategoria';

type AvatarCategoriaProps = {
  categoria: Pick<Categoria, 'nome' | 'icone'> | undefined;
  cor: string;
  className?: string;
};

/** Ícone da categoria num círculo tingido; sem categoria, o "?" tracejado do design. */
export function AvatarCategoria({ categoria, cor, className }: AvatarCategoriaProps) {
  if (!categoria) {
    return (
      <Avatar rotulo="Sem categoria" className={className}>
        ?
      </Avatar>
    );
  }
  return (
    <Avatar cor={cor} rotulo={categoria.nome} className={className}>
      <IconeCategoria
        nome={categoria.nome}
        icone={categoria.icone}
        aria-hidden
        className="size-[18px]"
        strokeWidth={1.9}
      />
    </Avatar>
  );
}
