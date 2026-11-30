import { useRouteError } from 'react-router';

import { Botao } from '@/ui/Botao';
import { Erro } from '@/ui/Estados';

/** Erro não tratado numa tela (errorElement do router). */
export function ErroInesperado() {
  const erro = useRouteError();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-safe">
      <Erro erro={erro} titulo="Algo deu errado" />
      <Botao larguraTotal onClick={() => window.location.assign('/')}>
        Recarregar o app
      </Botao>
    </main>
  );
}
