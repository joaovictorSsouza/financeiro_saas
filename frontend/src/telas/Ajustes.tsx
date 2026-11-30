import { ChevronRight, LogOut, Wallet } from 'lucide-react';
import { useState } from 'react';

import { useMe } from '@/api/consultas';
import { useAuth } from '@/auth/contexto';
import { Botao } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { ItemLista, Lista } from '@/ui/Lista';

export function Ajustes() {
  const { data: eu } = useMe();
  const { sair } = useAuth();
  const [saindo, setSaindo] = useState(false);

  return (
    <>
      <Cabecalho titulo="Ajustes" voltarPara="/" />
      <Lista>
        <ItemLista
          para="/ajustes/contas"
          inicio={
            <span className="flex size-10 items-center justify-center rounded-xl bg-elevado">
              <Wallet aria-hidden className="size-5" />
            </span>
          }
          titulo="Minhas contas"
          subtitulo="Corrente, poupança, cartão e carteira"
          fim={<ChevronRight aria-hidden className="size-5 text-secundario" />}
        />
      </Lista>
      {eu && <p className="px-1 text-xs text-secundario">Conectado como {eu.email}</p>}
      <Botao
        variante="secundario"
        larguraTotal
        carregando={saindo}
        icone={<LogOut className="size-5" />}
        onClick={async () => {
          setSaindo(true);
          await sair();
        }}
      >
        Sair
      </Botao>
    </>
  );
}
