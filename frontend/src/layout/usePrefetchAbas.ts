import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { prefetchAbas } from '@/api/prefetch';
import { useMes } from '@/estado/useMes';

/** Pré-carrega as abas ao entrar (depois do login ou ao abrir o app), ao trocar de mês e ao
 * voltar para o app (o iPhone suspende o PWA em segundo plano). */
export function usePrefetchAbas(): void {
  const cliente = useQueryClient();
  const { mes } = useMes();

  useEffect(() => {
    void prefetchAbas(cliente, mes);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void prefetchAbas(cliente, mes);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [cliente, mes]);
}
