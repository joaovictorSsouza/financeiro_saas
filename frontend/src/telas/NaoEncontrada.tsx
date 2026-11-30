import { Compass } from 'lucide-react';

import { BotaoLink } from '@/ui/Botao';
import { Vazio } from '@/ui/Estados';

export function NaoEncontrada() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-safe">
      <Vazio
        icone={<Compass className="size-6" />}
        titulo="Página não encontrada"
        descricao="O endereço não existe ou mudou."
        acao={
          <BotaoLink to="/" larguraTotal>
            Voltar ao início
          </BotaoLink>
        }
      />
    </main>
  );
}
