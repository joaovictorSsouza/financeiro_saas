import { Ellipsis, X } from 'lucide-react';
import { useState } from 'react';

import type { Categoria } from '@/api/consultas';
import type { MapaCategorias, TipoCategoria } from '@/lib/categorias';

import { cx } from './classes';
import { iconeDaCategoria } from './iconesCategoria';
import { Sheet } from './Sheet';

type BlocoProps = {
  rotulo: string;
  Icone: ReturnType<typeof iconeDaCategoria>;
  cor?: string | undefined;
  selecionado: boolean;
  onClick: () => void;
};

/** Bloco da grade de categorias (64 px, ícone + nome), como no lançamento do design. */
function Bloco({ rotulo, Icone, cor, selecionado, onClick }: BlocoProps) {
  return (
    <button
      type="button"
      aria-pressed={selecionado}
      onClick={onClick}
      className={cx(
        'flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-campo border-2 px-1 text-[11px]',
        selecionado ? 'font-semibold' : 'border-transparent bg-fundo text-texto-suave',
      )}
      style={
        selecionado && cor
          ? {
              color: cor,
              borderColor: cor,
              backgroundColor: `color-mix(in srgb, ${cor} 18%, #171b1f)`,
            }
          : undefined
      }
    >
      <Icone aria-hidden className="size-5" strokeWidth={1.8} />
      <span className="w-full truncate text-center">{rotulo}</span>
    </button>
  );
}

type GradeProps = {
  mapa: MapaCategorias;
  tipo: TipoCategoria;
  selecionada: string | null;
  aoEscolher: (id: string | null) => void;
  /** Quantos blocos antes do "Mais" (padrão: 7, numa grade de 4 colunas). */
  visiveis?: number;
};

/** Grade de categorias do lançamento rápido: as principais + "Mais" (todas, com subcategorias). */
export function GradeCategorias({ mapa, tipo, selecionada, aoEscolher, visiveis = 7 }: GradeProps) {
  const [tudoAberto, setTudoAberto] = useState(false);
  const raizes = mapa.arvore(tipo).map((g) => g.raiz);
  let principais = raizes.slice(0, visiveis);
  const escolhida = mapa.buscar(selecionada);
  // Escolheu uma categoria que não está entre as principais (ex.: subcategoria): mostra no lugar da última.
  if (escolhida && !principais.some((c) => c.id === escolhida.id)) {
    principais = [...principais.slice(0, visiveis - 1), escolhida];
  }

  return (
    <div className="grid grid-cols-4 gap-2">
      {principais.map((categoria) => (
        <Bloco
          key={categoria.id}
          rotulo={categoria.nome}
          Icone={iconeDaCategoria(categoria.nome, categoria.icone)}
          cor={mapa.cor(categoria.id)}
          selecionado={categoria.id === selecionada}
          onClick={() => aoEscolher(categoria.id === selecionada ? null : categoria.id)}
        />
      ))}
      <Bloco
        rotulo="Mais"
        Icone={Ellipsis}
        selecionado={false}
        onClick={() => setTudoAberto(true)}
      />
      <SeletorCategoria
        aberto={tudoAberto}
        aoFechar={() => setTudoAberto(false)}
        mapa={mapa}
        tipo={tipo}
        selecionada={selecionada}
        aoEscolher={(id) => {
          aoEscolher(id);
          setTudoAberto(false);
        }}
      />
    </div>
  );
}

type SeletorProps = {
  aberto: boolean;
  aoFechar: () => void;
  mapa: MapaCategorias;
  /** "todos": gastos e receitas, em seções (filtro de transações). */
  tipo: TipoCategoria | 'todos';
  selecionada: string | null;
  aoEscolher: (id: string | null) => void;
  /** Mostra a opção "Sem categoria". */
  permitirNenhuma?: boolean;
  titulo?: string;
};

/** Todas as categorias do tipo, agrupadas pela raiz, num painel. */
export function SeletorCategoria({
  aberto,
  aoFechar,
  mapa,
  tipo,
  selecionada,
  aoEscolher,
  permitirNenhuma = false,
  titulo = 'Categoria',
}: SeletorProps) {
  const secoes: { titulo?: string; tipo: TipoCategoria }[] =
    tipo === 'todos'
      ? [
          { titulo: 'Gastos', tipo: 'gasto' },
          { titulo: 'Receitas', tipo: 'receita' },
        ]
      : [{ tipo }];
  return (
    <Sheet aberto={aberto} aoFechar={aoFechar} titulo={titulo}>
      <div className="flex flex-col gap-4 pb-2">
        {permitirNenhuma && (
          <div className="grid grid-cols-4 gap-2">
            <Bloco
              rotulo="Sem categoria"
              Icone={X}
              selecionado={selecionada === null}
              onClick={() => aoEscolher(null)}
            />
          </div>
        )}
        {secoes.map((secao) => {
          const grupos = mapa.arvore(secao.tipo);
          return (
            <div key={secao.tipo} className="flex flex-col gap-2">
              {secao.titulo && <h3 className="text-xs text-secundario">{secao.titulo}</h3>}
              {grupos.map(({ raiz, filhas }) => {
                const cor = mapa.cor(raiz.id);
                return (
                  <section key={raiz.id} aria-label={raiz.nome} className="grid grid-cols-4 gap-2">
                    {[raiz, ...filhas].map((categoria: Categoria) => (
                      <Bloco
                        key={categoria.id}
                        rotulo={categoria.nome}
                        Icone={iconeDaCategoria(categoria.nome, categoria.icone)}
                        cor={cor}
                        selecionado={categoria.id === selecionada}
                        onClick={() => aoEscolher(categoria.id)}
                      />
                    ))}
                  </section>
                );
              })}
              {grupos.length === 0 && (
                <p className="py-6 text-center text-sm text-secundario">
                  Nenhuma categoria deste tipo.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
