import { useQuery } from '@tanstack/react-query';
import { List, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';

import { consultas, useContas, useTransacoes, type Transacao } from '@/api/consultas';
import { useMes } from '@/estado/useMes';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { rotuloDia } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { rotuloMes } from '@/lib/mes';
import { agruparPorDia } from '@/lib/transacoes';
import { useAtrasado } from '@/lib/useAtrasado';
import { Botao, BotaoLink } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { SeletorCategoria } from '@/ui/Categorias';
import { Chip } from '@/ui/Chip';
import { Carregando, Erro, Esmaecido, EsqueletoLista, TelaOffline, Vazio } from '@/ui/Estados';
import { ItemLista, Lista } from '@/ui/Lista';
import { MesSeletor } from '@/ui/MesSeletor';
import { Sheet } from '@/ui/Sheet';

import { EditarTransacao } from './EditarTransacao';
import { ItemTransacao } from './ItemTransacao';
import { useTrocarCategoria } from './useTrocarCategoria';

/**
 * Transações do mês, agrupadas por dia (docs/design/telas/Transacoes.dc.html). Os filtros
 * ficam na URL (`?categoria=`, `?conta=`, `?sem_categoria=1`, `?editar=<id>`): o dashboard
 * leva direto para uma categoria e o botão voltar do iPhone desfaz o filtro.
 */
export function Transacoes() {
  const { mes } = useMes();
  const [parametros, setParametros] = useSearchParams();
  const { mapa, isSuccess: categoriasProntas } = useMapaCategorias();
  const { data: contas = [] } = useContas();
  const [busca, setBusca] = useState(parametros.get('busca') ?? '');
  const buscaAtrasada = useAtrasado(busca.trim(), 300);
  const [filtroAberto, setFiltroAberto] = useState<'conta' | 'categoria' | null>(null);
  const [trocandoCategoria, setTrocandoCategoria] = useState<Transacao | null>(null);
  const { trocar } = useTrocarCategoria(mapa);

  const categoria = parametros.get('categoria') ?? undefined;
  const conta = parametros.get('conta') ?? undefined;
  const semCategoria = parametros.get('sem_categoria') === '1';
  const editarId = parametros.get('editar');

  const filtros = { mes, busca: buscaAtrasada, conta, categoria, semCategoria };
  const consulta = useTransacoes(filtros);
  const { data: totalSemCategoria } = useQuery(consultas.semCategoria(mes));
  const contasPorId = useMemo(() => new Map(contas.map((c) => [c.id, c])), [contas]);

  const transacoes = useMemo(
    () => consulta.data?.pages.flatMap((p) => p.results) ?? [],
    [consulta.data],
  );
  const grupos = useMemo(() => agruparPorDia(transacoes), [transacoes]);

  // A transação em edição: da lista, ou buscada pelo id (link do dashboard).
  const naLista = transacoes.find((t) => t.id === editarId);
  const detalhe = useQuery({
    ...consultas.transacao(editarId ?? ''),
    enabled: !!editarId && !naLista,
  });
  const emEdicao = naLista ?? detalhe.data;

  const definir = (mudancas: Record<string, string | null>) => {
    setParametros(
      (atual) => {
        const novo = new URLSearchParams(atual);
        for (const [chave, valor] of Object.entries(mudancas)) {
          if (valor === null) novo.delete(chave);
          else novo.set(chave, valor);
        }
        return novo;
      },
      { replace: true },
    );
  };

  const semFiltros = !categoria && !conta && !semCategoria && !buscaAtrasada;
  const nomeConta = conta ? contasPorId.get(conta)?.nome : undefined;
  const nomeCategoria = categoria ? mapa.buscar(categoria)?.nome : undefined;

  let lista;
  if (consulta.isError) {
    lista = <Erro erro={consulta.error} aoTentarDeNovo={() => void consulta.refetch()} />;
  } else if (consulta.isPending || !categoriasProntas) {
    lista =
      consulta.fetchStatus === 'paused' ? (
        <TelaOffline />
      ) : (
        <EsqueletoLista rotulo="Carregando as transações" linhas={7} />
      );
  } else if (grupos.length === 0) {
    lista = semFiltros ? (
      <Vazio
        icone={<List className="size-6" />}
        titulo={`Nada em ${rotuloMes(mes).toLowerCase()}`}
        descricao="Toque no + para lançar um gasto ou uma receita."
        acao={
          <BotaoLink to="/lancamento" larguraTotal>
            Novo lançamento
          </BotaoLink>
        }
      />
    ) : (
      <Vazio
        icone={<Search className="size-6" />}
        titulo="Nenhuma transação com esses filtros"
        acao={
          <Botao
            variante="secundario"
            larguraTotal
            onClick={() => {
              setBusca('');
              definir({ categoria: null, conta: null, sem_categoria: null });
            }}
          >
            Limpar filtros
          </Botao>
        }
      />
    );
  } else {
    lista = (
      <>
        {grupos.map((grupo) => (
          <section
            key={grupo.data}
            className="flex flex-col gap-1.5"
            aria-label={rotuloDia(grupo.data)}
          >
            <div className="flex justify-between px-1 py-1 text-xs text-secundario">
              <h2>{rotuloDia(grupo.data)}</h2>
              <span className="num">
                {formatarCentavos(grupo.total, { sinal: grupo.total > 0 ? 'sempre' : 'auto' })}
              </span>
            </div>
            <ul className="divide-y divide-divisoria rounded-item bg-cartao px-3.5 py-1">
              {grupo.transacoes.map((t) => (
                <ItemTransacao
                  key={t.id}
                  transacao={t}
                  mapa={mapa}
                  contas={contasPorId}
                  aoAbrir={() => definir({ editar: t.id })}
                  aoEscolherCategoria={() => setTrocandoCategoria(t)}
                />
              ))}
            </ul>
          </section>
        ))}
        {consulta.hasNextPage && (
          <Botao
            variante="secundario"
            larguraTotal
            carregando={consulta.isFetchingNextPage}
            onClick={() => void consulta.fetchNextPage()}
          >
            Carregar mais
          </Botao>
        )}
      </>
    );
  }

  return (
    <>
      <Cabecalho titulo="Transações" direita={<MesSeletor compacto />} />

      <label className="flex h-11 items-center gap-2.5 rounded-campo bg-cartao px-3.5">
        <Search aria-hidden className="size-[18px] text-secundario" />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar descrição ou valor"
          aria-label="Buscar transações"
          enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent text-base text-texto outline-none placeholder:text-mudo"
        />
        {busca && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => setBusca('')}
            className="-mr-2 inline-flex size-11 items-center justify-center text-secundario"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
      </label>

      <div className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-1">
        <Chip
          ativo={semFiltros}
          onClick={() => {
            setBusca('');
            definir({ categoria: null, conta: null, sem_categoria: null });
          }}
        >
          Todas
        </Chip>
        <Chip
          ativo={semCategoria}
          contador={totalSemCategoria}
          onClick={() => definir({ sem_categoria: semCategoria ? null : '1', categoria: null })}
        >
          Sem categoria
        </Chip>
        <Chip ativo={!!conta} onClick={() => setFiltroAberto('conta')}>
          {nomeConta ?? 'Contas'}
        </Chip>
        <Chip ativo={!!categoria} onClick={() => setFiltroAberto('categoria')}>
          {nomeCategoria ?? 'Categoria'}
        </Chip>
      </div>

      <Esmaecido ativo={consulta.isPlaceholderData}>{lista}</Esmaecido>

      <Sheet
        aberto={filtroAberto === 'conta'}
        aoFechar={() => setFiltroAberto(null)}
        titulo="Filtrar por conta"
      >
        <Lista>
          <ItemLista
            titulo="Todas as contas"
            aoTocar={() => {
              definir({ conta: null });
              setFiltroAberto(null);
            }}
            fim={!conta ? <span className="text-destaque">✓</span> : undefined}
          />
          {contas.map((c) => (
            <ItemLista
              key={c.id}
              titulo={c.nome}
              subtitulo={c.ativa === false ? 'desativada' : undefined}
              aoTocar={() => {
                definir({ conta: c.id });
                setFiltroAberto(null);
              }}
              fim={conta === c.id ? <span className="text-destaque">✓</span> : undefined}
            />
          ))}
        </Lista>
        {conta && (
          <Botao
            variante="secundario"
            larguraTotal
            onClick={() => {
              definir({ conta: null });
              setFiltroAberto(null);
            }}
          >
            Limpar filtro
          </Botao>
        )}
      </Sheet>

      <SeletorCategoria
        aberto={filtroAberto === 'categoria'}
        aoFechar={() => setFiltroAberto(null)}
        titulo="Filtrar por categoria"
        mapa={mapa}
        tipo="todos"
        selecionada={categoria ?? null}
        permitirNenhuma
        aoEscolher={(id) => {
          definir(
            id ? { categoria: id, sem_categoria: null } : { categoria: null, sem_categoria: '1' },
          );
          setFiltroAberto(null);
        }}
      />

      <SeletorCategoria
        aberto={trocandoCategoria !== null}
        aoFechar={() => setTrocandoCategoria(null)}
        titulo="Escolher categoria"
        mapa={mapa}
        tipo={trocandoCategoria?.tipo === 'entrada' ? 'todos' : 'gasto'}
        selecionada={trocandoCategoria?.categoria ?? null}
        aoEscolher={(id) => {
          if (trocandoCategoria) trocar(trocandoCategoria.id, id);
          setTrocandoCategoria(null);
        }}
      />

      <Sheet
        aberto={!!editarId}
        aoFechar={() => definir({ editar: null })}
        titulo="Editar transação"
      >
        {emEdicao ? (
          <EditarTransacao
            key={emEdicao.id}
            transacao={emEdicao}
            contas={contas}
            mapa={mapa}
            aoConcluir={() => definir({ editar: null })}
          />
        ) : detalhe.isError ? (
          <Erro erro={detalhe.error} aoTentarDeNovo={() => void detalhe.refetch()} />
        ) : (
          <Carregando linhas={2} />
        )}
      </Sheet>
    </>
  );
}
