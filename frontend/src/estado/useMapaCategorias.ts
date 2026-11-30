import { useMemo } from 'react';

import { useCategorias } from '@/api/consultas';
import { MapaCategorias } from '@/lib/categorias';

/** Categorias do usuário com acesso por id, cor (paleta do design) e árvore por tipo. */
export function useMapaCategorias() {
  const consulta = useCategorias();
  const mapa = useMemo(() => new MapaCategorias(consulta.data ?? []), [consulta.data]);
  return { ...consulta, mapa };
}
