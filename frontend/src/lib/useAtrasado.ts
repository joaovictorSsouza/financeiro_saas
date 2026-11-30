import { useEffect, useState } from 'react';

/** O valor só muda depois de `ms` sem alterações (busca enquanto digita). */
export function useAtrasado<T>(valor: T, ms = 300): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const temporizador = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(temporizador);
  }, [valor, ms]);
  return atrasado;
}
