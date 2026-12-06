import { useEffect } from 'react';

import { prefetchAbas } from '@/api/prefetch';
import { definirAtualizacaoExtra, definirAvisoDeFalha } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMes } from '@/estado/useMes';

/**
 * Liga a sincronização central (api/sincronizacao.ts) ao app: depois de uma escrita, além
 * das consultas da tela, refaz as do mês aberto (o que as abas mostram); e uma gravação que
 * falhar vira um aviso vermelho. Não desenha nada. (`prefetch={false}` nos testes de tela.)
 */
export function Sincronizacao({ prefetch = true }: { prefetch?: boolean }) {
  const { mes } = useMes();
  const avisar = useAvisar();

  useEffect(
    () =>
      definirAvisoDeFalha((mensagem) => {
        avisar({ mensagem, tom: 'erro', duracao: 6000 });
      }),
    [avisar],
  );

  useEffect(() => {
    if (!prefetch) return;
    return definirAtualizacaoExtra((c) => prefetchAbas(c, mes));
  }, [prefetch, mes]);

  return null;
}
