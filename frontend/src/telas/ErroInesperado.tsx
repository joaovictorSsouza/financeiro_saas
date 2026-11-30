import { useRouteError } from 'react-router';

import { Botao } from '@/ui/Botao';
import { Erro } from '@/ui/Estados';
import { TelaRolavel } from '@/layout/TelaRolavel';

/** Erro não tratado numa tela (errorElement do router). */
export function ErroInesperado() {
  const erro = useRouteError();
  return (
    <TelaRolavel className="flex min-h-full max-w-md flex-col justify-center gap-4 pb-safe">
      <Erro erro={erro} titulo="Algo deu errado" />
      <Botao larguraTotal onClick={() => window.location.assign('/')}>
        Recarregar o app
      </Botao>
    </TelaRolavel>
  );
}
