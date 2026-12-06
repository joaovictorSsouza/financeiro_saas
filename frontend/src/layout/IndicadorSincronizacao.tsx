import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/** Só aparece se a busca passar disso (buscas rápidas não piscam o indicador). */
export const ATRASO_INDICADOR_MS = 300;

/**
 * Ponto discreto no topo enquanto há gravação ou busca em andamento (ex.: o refetch que
 * continua em segundo plano depois que o formulário fechou).
 */
export function IndicadorSincronizacao() {
  const ocupado = useIsFetching() + useIsMutating() > 0;
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    if (!ocupado) return;
    const temporizador = setTimeout(() => {
      setVisivel(true);
    }, ATRASO_INDICADOR_MS);
    return () => {
      clearTimeout(temporizador);
      setVisivel(false);
    };
  }, [ocupado]);

  if (!ocupado || !visivel) return null;
  return (
    <div
      role="progressbar"
      aria-label="Sincronizando"
      className="pointer-events-none absolute top-[calc(env(safe-area-inset-top)+4px)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-elevado/90 px-2 py-1"
    >
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-destaque" />
      <span
        aria-hidden
        className="size-1.5 animate-pulse rounded-full bg-destaque [animation-delay:150ms]"
      />
      <span
        aria-hidden
        className="size-1.5 animate-pulse rounded-full bg-destaque [animation-delay:300ms]"
      />
    </div>
  );
}
