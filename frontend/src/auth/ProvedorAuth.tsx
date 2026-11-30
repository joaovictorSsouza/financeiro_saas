import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, type Esquemas } from '@/api/cliente';
import { exigir } from '@/api/erros';
import { apagarCachePersistido } from '@/lib/cachePersistido';

import { ContextoAutenticacao, type EstadoAuth } from './contexto';
import {
  CHAVE_REFRESH,
  aoExpirarSessao,
  definirTokens,
  lerRefresh,
  limparSessao,
  renovarAccess,
  temSessao,
} from './sessao';

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<EstadoAuth>(() => (temSessao() ? 'verificando' : 'anonimo'));

  const encerrarLocalmente = useCallback(() => {
    limparSessao();
    queryClient.clear();
    apagarCachePersistido();
    setEstado('anonimo');
  }, [queryClient]);

  // App aberto com um refresh salvo: troca por um access novo.
  useEffect(() => {
    if (estado !== 'verificando') return;
    let ativo = true;
    renovarAccess()
      .then((access) => {
        if (ativo) setEstado(access ? 'autenticado' : 'anonimo');
      })
      .catch(() => {
        // Sem rede (ou servidor fora): continua logado; as telas mostram o estado offline.
        if (ativo) setEstado('autenticado');
      });
    return () => {
      ativo = false;
    };
  }, [estado]);

  // Refresh recusado pelo backend (expirou ou foi revogado).
  useEffect(() => aoExpirarSessao(encerrarLocalmente), [encerrarLocalmente]);

  // Logout em outra aba.
  useEffect(() => {
    const aoMudarStorage = (evento: StorageEvent) => {
      if (evento.key === CHAVE_REFRESH && evento.newValue === null) encerrarLocalmente();
    };
    window.addEventListener('storage', aoMudarStorage);
    return () => window.removeEventListener('storage', aoMudarStorage);
  }, [encerrarLocalmente]);

  const entrar = useCallback(
    async (dados: Esquemas['LoginRequest']) => {
      const tokens = exigir(await api.POST('/api/v1/auth/login/', { body: dados }));
      queryClient.clear();
      apagarCachePersistido();
      definirTokens(tokens);
      setEstado('autenticado');
    },
    [queryClient],
  );

  const registrar = useCallback(
    async (dados: Esquemas['RegistroRequest']) => {
      const resposta = exigir(await api.POST('/api/v1/auth/registro/', { body: dados }));
      queryClient.clear();
      apagarCachePersistido();
      definirTokens({ access: resposta.access, refresh: resposta.refresh });
      setEstado('autenticado');
    },
    [queryClient],
  );

  const sair = useCallback(async () => {
    const refresh = lerRefresh();
    try {
      // Invalida o refresh no servidor (blacklist). Se falhar (offline), sai mesmo assim.
      if (refresh) await api.POST('/api/v1/auth/logout/', { body: { refresh } });
    } catch {
      // ignora
    } finally {
      encerrarLocalmente();
    }
  }, [encerrarLocalmente]);

  const valor = useMemo(
    () => ({ estado, entrar, registrar, sair }),
    [estado, entrar, registrar, sair],
  );
  return <ContextoAutenticacao value={valor}>{children}</ContextoAutenticacao>;
}
