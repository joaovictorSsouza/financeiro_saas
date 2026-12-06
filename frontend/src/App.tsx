import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router';

import { ProvedorAuth } from '@/auth/ProvedorAuth';
import { RotaProtegida, RotaPublica } from '@/auth/Rotas';
import { temSessao } from '@/auth/sessao';
import { ProvedorAvisos } from '@/estado/ProvedorAvisos';
import { ProvedorMes } from '@/estado/mes';
import { ExigeContas } from '@/layout/ExigeContas';
import { LayoutApp } from '@/layout/LayoutApp';
import { Sincronizacao } from '@/layout/Sincronizacao';
import { persistirCache, restaurarCache } from '@/lib/cachePersistido';
import { acompanharVoltaDoSegundoPlano, criarQueryClient } from '@/lib/queryClient';
import { AvisoAtualizacao } from '@/pwa/AvisoAtualizacao';
import { Ajustes } from '@/telas/ajustes/Ajustes';
import { Categorias } from '@/telas/ajustes/Categorias';
import { Orcamentos } from '@/telas/ajustes/Orcamentos';
import { Regras } from '@/telas/ajustes/Regras';
import { Analises } from '@/telas/analises/Analises';
import { Login } from '@/telas/auth/Login';
import { Registro } from '@/telas/auth/Registro';
import { PassoContas } from '@/telas/boas-vindas/PassoContas';
import { PassoFixas } from '@/telas/boas-vindas/PassoFixas';
import { MinhasContas } from '@/telas/contas/MinhasContas';
import { ContasDoMes } from '@/telas/contas-do-mes/ContasDoMes';
import { ContasFixas } from '@/telas/contas-do-mes/ContasFixas';
import { ErroInesperado } from '@/telas/ErroInesperado';
import { Inicio } from '@/telas/inicio/Inicio';
import { Lancamento } from '@/telas/lancamento/Lancamento';
import { NaoEncontrada } from '@/telas/NaoEncontrada';
import { Transacoes } from '@/telas/transacoes/Transacoes';

const router = createBrowserRouter([
  {
    errorElement: <ErroInesperado />,
    children: [
      {
        element: <RotaPublica />,
        children: [
          { path: '/login', element: <Login /> },
          { path: '/registro', element: <Registro /> },
        ],
      },
      {
        element: <RotaProtegida />,
        children: [
          // Primeiro acesso: fora do layout com abas.
          { path: '/boas-vindas', element: <PassoContas /> },
          { path: '/boas-vindas/fixas', element: <PassoFixas /> },
          {
            element: <ExigeContas />,
            children: [
              // Lançamento rápido: tela cheia, sem a barra inferior.
              { path: '/lancamento', element: <Lancamento /> },
              {
                element: <LayoutApp />,
                children: [
                  { index: true, element: <Inicio /> },
                  { path: '/transacoes', element: <Transacoes /> },
                  { path: '/contas', element: <ContasDoMes /> },
                  { path: '/contas/fixas', element: <ContasFixas /> },
                  { path: '/analises', element: <Analises /> },
                  { path: '/ajustes', element: <Ajustes /> },
                  { path: '/ajustes/contas', element: <MinhasContas /> },
                  { path: '/ajustes/categorias', element: <Categorias /> },
                  { path: '/ajustes/regras', element: <Regras /> },
                  { path: '/ajustes/orcamentos', element: <Orcamentos /> },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NaoEncontrada /> },
    ],
  },
]);

const queryClient = criarQueryClient();
// Abertura do app: mostra na hora os últimos dados salvos (se houver sessão) enquanto a
// renovação do token e as consultas novas acontecem.
if (temSessao()) restaurarCache(queryClient);
persistirCache(queryClient, temSessao);
// Ao voltar do segundo plano (visibilitychange e pageshow), a tela busca de novo.
acompanharVoltaDoSegundoPlano();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ProvedorAuth>
        <ProvedorMes>
          <ProvedorAvisos>
            <Sincronizacao />
            <RouterProvider router={router} />
            <AvisoAtualizacao />
          </ProvedorAvisos>
        </ProvedorMes>
      </ProvedorAuth>
    </QueryClientProvider>
  );
}
