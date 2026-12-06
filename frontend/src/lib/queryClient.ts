import { MutationCache, QueryClient, focusManager } from '@tanstack/react-query';

import { ErroApi } from '@/api/erros';
import { aoFalharGravacao, aposGravar } from '@/api/sincronizacao';

type Opcoes = {
  /** Tentativas nas consultas (os testes desligam). */
  retry?: boolean;
};

export function criarQueryClient({ retry = true }: Opcoes = {}): QueryClient {
  const cliente: QueryClient = new QueryClient({
    // Toda escrita invalida e refaz os dados (api/sincronizacao.ts), num ponto só.
    mutationCache: new MutationCache({
      onSuccess: (_dados, _variaveis, _contexto, mutacao) => aposGravar(cliente, mutacao.meta),
      onError: (erro, _variaveis, _contexto, mutacao) => {
        aoFalharGravacao(erro, mutacao.meta);
      },
    }),
    defaultOptions: {
      queries: {
        // Só para a troca de abas ser instantânea: depois de uma escrita tudo é invalidado,
        // e ao voltar para o app a tela busca de novo mesmo com dados "frescos".
        staleTime: 60_000,
        refetchOnWindowFocus: 'always',
        refetchOnReconnect: 'always',
        // Erros 4xx não melhoram tentando de novo.
        retry: retry
          ? (tentativas, erro) => !(erro instanceof ErroApi && erro.status < 500) && tentativas < 2
          : false,
      },
      mutations: {
        retry: false,
        // Sem rede, a gravação falha na hora (e o aviso aparece) em vez de ficar pausada
        // esperando a conexão, com o "Salvar" girando sem fim.
        networkMode: 'always',
      },
    },
  });
  return cliente;
}

/**
 * Volta do segundo plano: o TanStack Query já escuta `visibilitychange`; o `pageshow` cobre
 * a página restaurada do bfcache no Safari, que nem sempre dispara os outros eventos. Com
 * `refetchOnWindowFocus: 'always'`, as consultas da tela buscam de novo.
 */
export function acompanharVoltaDoSegundoPlano(): void {
  focusManager.setEventListener((definirFoco) => {
    const aoMudar = () => {
      definirFoco(document.visibilityState === 'visible');
    };
    const aoMostrar = (evento: PageTransitionEvent) => {
      if (evento.persisted) {
        // Força a transição (o estado guardado pode já ser "visível").
        definirFoco(false);
        definirFoco(true);
      }
    };
    document.addEventListener('visibilitychange', aoMudar);
    window.addEventListener('pageshow', aoMostrar);
    return () => {
      document.removeEventListener('visibilitychange', aoMudar);
      window.removeEventListener('pageshow', aoMostrar);
    };
  });
}
