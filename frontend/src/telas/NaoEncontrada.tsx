import { Compass } from 'lucide-react';

import { BotaoLink } from '@/ui/Botao';
import { Vazio } from '@/ui/Estados';
import { TelaRolavel } from '@/layout/TelaRolavel';

export function NaoEncontrada() {
  return (
    <TelaRolavel className="flex min-h-full max-w-md flex-col justify-center pb-safe">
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
    </TelaRolavel>
  );
}
