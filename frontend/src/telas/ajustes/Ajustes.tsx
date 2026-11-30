import {
  ChevronRight,
  FileDown,
  ListOrdered,
  LogOut,
  PiggyBank,
  Tags,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { useMe } from '@/api/consultas';
import { useAuth } from '@/auth/contexto';
import { Botao } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { ItemLista, Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { ExportarCsv } from './ExportarCsv';

function Icone({ Componente }: { Componente: LucideIcon }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-elevado">
      <Componente aria-hidden className="size-5" />
    </span>
  );
}

const seta = <ChevronRight aria-hidden className="size-5 shrink-0 text-secundario" />;

/** Engrenagem do Início. Nada da Pluggy aparece aqui (integração desligada no produto). */
export function Ajustes() {
  const { data: eu } = useMe();
  const { sair } = useAuth();
  const [saindo, setSaindo] = useState(false);
  const [exportando, setExportando] = useState(false);

  return (
    <>
      <Cabecalho titulo="Ajustes" voltarPara="/" />
      <Lista aria-label="Ajustes">
        <ItemLista
          para="/ajustes/contas"
          inicio={<Icone Componente={Wallet} />}
          titulo="Minhas contas"
          subtitulo="Corrente, poupança, cartão e carteira"
          fim={seta}
        />
        <ItemLista
          para="/ajustes/categorias"
          inicio={<Icone Componente={Tags} />}
          titulo="Categorias"
          subtitulo="Nomes, ícones e cores"
          fim={seta}
        />
        <ItemLista
          para="/ajustes/regras"
          inicio={<Icone Componente={ListOrdered} />}
          titulo="Regras de categoria"
          subtitulo="Categorizar pela descrição"
          fim={seta}
        />
        <ItemLista
          para="/ajustes/orcamentos"
          inicio={<Icone Componente={PiggyBank} />}
          titulo="Orçamentos"
          subtitulo="Limite mensal por categoria"
          fim={seta}
        />
        <ItemLista
          aoTocar={() => setExportando(true)}
          inicio={<Icone Componente={FileDown} />}
          titulo="Exportar CSV"
          subtitulo="Transações de um mês ou intervalo"
          fim={seta}
        />
      </Lista>
      {eu && <p className="truncate px-1 text-xs text-secundario">Conectado como {eu.email}</p>}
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
      <Sheet aberto={exportando} aoFechar={() => setExportando(false)} titulo="Exportar CSV">
        <ExportarCsv />
      </Sheet>
    </>
  );
}
