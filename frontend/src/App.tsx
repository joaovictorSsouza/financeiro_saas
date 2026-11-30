import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router';

import { ProvedorAuth } from '@/auth/ProvedorAuth';
import { RotaProtegida, RotaPublica } from '@/auth/Rotas';
import { ProvedorMes } from '@/estado/mes';
import { LayoutApp } from '@/layout/LayoutApp';
import { criarQueryClient } from '@/lib/queryClient';
import { AvisoAtualizacao } from '@/pwa/AvisoAtualizacao';
import { Ajustes } from '@/telas/Ajustes';
import { Analises } from '@/telas/Analises';
import { Login } from '@/telas/auth/Login';
import { Registro } from '@/telas/auth/Registro';
import { ContasDoMes } from '@/telas/ContasDoMes';
import { ErroInesperado } from '@/telas/ErroInesperado';
import { Inicio } from '@/telas/Inicio';
import { Lancamento } from '@/telas/Lancamento';
import { MinhasContas } from '@/telas/MinhasContas';
import { NaoEncontrada } from '@/telas/NaoEncontrada';
import { Transacoes } from '@/telas/Transacoes';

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
          {
            element: <LayoutApp />,
            children: [
              { index: true, element: <Inicio /> },
              { path: '/transacoes', element: <Transacoes /> },
              { path: '/lancamento', element: <Lancamento /> },
              { path: '/contas', element: <ContasDoMes /> },
              { path: '/analises', element: <Analises /> },
              { path: '/ajustes', element: <Ajustes /> },
              { path: '/ajustes/contas', element: <MinhasContas /> },
            ],
          },
        ],
      },
      { path: '*', element: <NaoEncontrada /> },
    ],
  },
]);

const queryClient = criarQueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ProvedorAuth>
        <ProvedorMes>
          <RouterProvider router={router} />
          <AvisoAtualizacao />
        </ProvedorMes>
      </ProvedorAuth>
    </QueryClientProvider>
  );
}
