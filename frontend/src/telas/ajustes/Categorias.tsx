import { Plus } from 'lucide-react';
import { useState } from 'react';

import type { Categoria } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import type { TipoCategoria } from '@/lib/categorias';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta } from '@/ui/Estados';
import { ItemLista, Lista } from '@/ui/Lista';
import { Segmentado } from '@/ui/Segmentado';
import { Sheet } from '@/ui/Sheet';

import { FormCategoria, type AcaoCategoria } from './FormCategoria';

const MENSAGENS: Record<AcaoCategoria, string> = {
  criada: 'Categoria adicionada.',
  salva: 'Categoria salva.',
  desativada: 'Categoria desativada.',
  reativada: 'Categoria reativada.',
  apagada: 'Categoria apagada.',
};

type Edicao = { modo: 'nova' } | { modo: 'editar'; categoria: Categoria } | null;

export function Categorias() {
  const consulta = useMapaCategorias();
  const { mapa } = consulta;
  const avisar = useAvisar();
  const [tipo, setTipo] = useState<NonNullable<TipoCategoria>>('gasto');
  const [edicao, setEdicao] = useState<Edicao>(null);

  const item = (c: Categoria, sub: boolean) => (
    <ItemLista
      key={c.id}
      aoTocar={() => setEdicao({ modo: 'editar', categoria: c })}
      esmaecido={c.ativa === false}
      className={sub ? 'min-h-[52px] pl-7' : undefined}
      inicio={
        <AvatarCategoria
          categoria={c}
          cor={mapa.cor(c.id)}
          className={sub ? 'size-8' : undefined}
        />
      }
      titulo={c.nome}
      subtitulo={c.ativa === false ? 'Desativada' : undefined}
    />
  );

  return (
    <>
      <Cabecalho
        titulo="Categorias"
        voltarPara="/ajustes"
        direita={
          <BotaoIcone rotulo="Nova categoria" onClick={() => setEdicao({ modo: 'nova' })}>
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <Segmentado
        rotulo="Tipo de categoria"
        opcoes={[
          { valor: 'gasto', rotulo: 'Gastos' },
          { valor: 'receita', rotulo: 'Receitas' },
        ]}
        valor={tipo}
        aoMudar={setTipo}
      />
      <EstadoConsulta consulta={consulta}>
        {() => {
          const grupos = mapa.arvoreCompleta(tipo);
          if (grupos.length === 0) {
            return (
              <p className="px-1 py-6 text-center text-sm text-secundario">
                Nenhuma categoria de {tipo === 'gasto' ? 'gasto' : 'receita'}.
              </p>
            );
          }
          return (
            <Lista aria-label={tipo === 'gasto' ? 'Categorias de gasto' : 'Categorias de receita'}>
              {grupos.flatMap(({ raiz, filhas }) => [
                item(raiz, false),
                ...filhas.map((f) => item(f, true)),
              ])}
            </Lista>
          );
        }}
      </EstadoConsulta>
      <p className="px-1 text-xs text-secundario">
        Categoria com lançamentos ou contas fixas não pode ser apagada: desative-a.
      </p>

      <Sheet
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao?.modo === 'editar' ? 'Editar categoria' : 'Nova categoria'}
      >
        {edicao && (
          <FormCategoria
            key={edicao.modo === 'editar' ? edicao.categoria.id : `nova-${tipo}`}
            mapa={mapa}
            categoria={edicao.modo === 'editar' ? edicao.categoria : undefined}
            tipo={edicao.modo === 'editar' ? (edicao.categoria.tipo ?? 'gasto') : tipo}
            aoConcluir={(acao) => {
              avisar({ mensagem: MENSAGENS[acao] });
              setEdicao(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
