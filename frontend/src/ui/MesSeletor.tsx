import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { useMes } from '@/estado/useMes';
import { mesAtual, montarMes, nomeDoMes, partesDoMes, rotuloMes } from '@/lib/mes';

import { Botao } from './Botao';
import { cx } from './classes';
import { Sheet } from './Sheet';

/** "Novembro 2026 ▾": abre um painel para escolher o mês (compartilhado entre as telas). */
export function MesSeletor({
  className,
  compacto = false,
}: {
  className?: string;
  compacto?: boolean;
}) {
  const { mes, definirMes } = useMes();
  const [aberto, setAberto] = useState(false);
  const [ano, setAno] = useState(() => partesDoMes(mes).ano);
  const atual = mesAtual();

  const abrir = () => {
    setAno(partesDoMes(mes).ano);
    setAberto(true);
  };
  const escolher = (novo: ReturnType<typeof montarMes>) => {
    definirMes(novo);
    setAberto(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        aria-haspopup="dialog"
        aria-label={`Mês: ${rotuloMes(mes)}. Trocar mês`}
        className={cx(
          'inline-flex min-h-11 items-center gap-1.5',
          compacto ? 'text-[13px] text-secundario' : 'num text-[22px] font-semibold',
          className,
        )}
      >
        {rotuloMes(mes)}
        <ChevronDown aria-hidden className="size-4 text-secundario" />
      </button>

      <Sheet aberto={aberto} aoFechar={() => setAberto(false)} titulo="Escolher mês">
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Ano anterior"
            onClick={() => setAno((a) => a - 1)}
            className="inline-flex size-11 items-center justify-center rounded-full bg-elevado"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <span className="num text-lg font-semibold">{ano}</span>
          <button
            type="button"
            aria-label="Próximo ano"
            onClick={() => setAno((a) => a + 1)}
            className="inline-flex size-11 items-center justify-center rounded-full bg-elevado"
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 12 }, (_, i) => {
            const opcao = montarMes(ano, i + 1);
            const selecionado = opcao === mes;
            return (
              <button
                key={opcao}
                type="button"
                aria-pressed={selecionado}
                onClick={() => escolher(opcao)}
                className={cx(
                  'min-h-12 rounded-campo text-sm',
                  selecionado ? 'bg-destaque font-semibold text-fundo' : 'bg-fundo text-texto',
                  !selecionado && opcao === atual && 'ring-1 ring-destaque',
                )}
              >
                {nomeDoMes(i + 1).slice(0, 3)}
              </button>
            );
          })}
        </div>
        <Botao variante="secundario" larguraTotal onClick={() => escolher(atual)}>
          Ir para o mês atual
        </Botao>
      </Sheet>
    </>
  );
}
