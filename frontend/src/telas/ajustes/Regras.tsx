import { ArrowDown, ArrowUp, ListOrdered, Plus } from 'lucide-react';
import { useState } from 'react';

import { useRegras, type Regra } from '@/api/consultas';
import { mensagemAmigavel } from '@/api/erros';
import { useAplicarRegras, useReordenarRegras } from '@/api/mutacoes';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { ROTULO_OPERADOR, moverRegra, ordenarRegras, prioridadeDaNova } from '@/lib/regras';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta, Vazio } from '@/ui/Estados';
import { Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { FormRegra, type AcaoRegra } from './FormRegra';

const MENSAGENS: Record<AcaoRegra, string> = {
  criada: 'Regra criada. Ela vale para os próximos lançamentos.',
  salva: 'Regra salva.',
  apagada: 'Regra apagada.',
};

type Edicao = { modo: 'nova' } | { modo: 'editar'; regra: Regra } | null;

/** Regras de categoria na ordem em que valem; ↑/↓ mudam a prioridade. */
export function Regras() {
  const consulta = useRegras();
  const { mapa } = useMapaCategorias();
  const reordenar = useReordenarRegras();
  const aplicar = useAplicarRegras();
  const avisar = useAvisar();
  const [edicao, setEdicao] = useState<Edicao>(null);
  const regras = ordenarRegras(consulta.data ?? []);

  const mover = (indice: number, sentido: -1 | 1) => {
    reordenar.mutate(moverRegra(regras, indice, sentido), {
      onError: (e) => avisar({ mensagem: mensagemAmigavel(e), tom: 'erro' }),
    });
  };

  const aplicarExistentes = () => {
    aplicar.mutate(undefined, {
      onSuccess: ({ alteradas }) =>
        avisar({
          mensagem:
            alteradas === 0
              ? 'Nenhuma transação mudou de categoria.'
              : `${String(alteradas)} ${alteradas === 1 ? 'transação mudou' : 'transações mudaram'} de categoria.`,
        }),
      onError: (e) => avisar({ mensagem: mensagemAmigavel(e), tom: 'erro' }),
    });
  };

  return (
    <>
      <Cabecalho
        titulo="Regras"
        voltarPara="/ajustes"
        direita={
          <BotaoIcone rotulo="Nova regra" onClick={() => setEdicao({ modo: 'nova' })}>
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <EstadoConsulta consulta={consulta}>
        {() =>
          regras.length === 0 ? (
            <Vazio
              icone={<ListOrdered className="size-6" />}
              titulo="Nenhuma regra ainda"
              descricao="Uma regra categoriza sozinha os lançamentos pela descrição. Ex.: “uber” vai para Transporte."
              acao={
                <Botao larguraTotal onClick={() => setEdicao({ modo: 'nova' })}>
                  Criar regra
                </Botao>
              }
            />
          ) : (
            <>
              <p className="px-1 text-xs text-secundario">
                A de cima vale primeiro quando mais de uma regra serve.
              </p>
              <Lista aria-label="Regras">
                {regras.map((r, i) => {
                  const categoria = mapa.buscar(r.categoria);
                  const descricao = `${ROTULO_OPERADOR[r.operador ?? 'contem']} “${r.valor}”`;
                  return (
                    <li key={r.id} className="flex min-h-[60px] items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEdicao({ modo: 'editar', regra: r })}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <AvatarCategoria categoria={categoria} cor={mapa.cor(r.categoria)} />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate text-sm">{descricao}</span>
                          <span className="truncate text-[11px] text-secundario">
                            → {categoria?.nome ?? 'Categoria apagada'}
                          </span>
                        </span>
                      </button>
                      <BotaoIcone
                        rotulo={`Subir ${descricao}`}
                        disabled={i === 0 || reordenar.isPending}
                        onClick={() => mover(i, -1)}
                        className="shrink-0 disabled:opacity-30"
                      >
                        <ArrowUp aria-hidden className="size-4" />
                      </BotaoIcone>
                      <BotaoIcone
                        rotulo={`Descer ${descricao}`}
                        disabled={i === regras.length - 1 || reordenar.isPending}
                        onClick={() => mover(i, 1)}
                        className="shrink-0 disabled:opacity-30"
                      >
                        <ArrowDown aria-hidden className="size-4" />
                      </BotaoIcone>
                    </li>
                  );
                })}
              </Lista>
              <Botao
                variante="secundario"
                larguraTotal
                carregando={aplicar.isPending}
                onClick={aplicarExistentes}
              >
                Aplicar às transações existentes
              </Botao>
              <p className="px-1 text-xs text-secundario">
                Recategoriza os lançamentos já feitos. As categorias que você escolheu à mão não
                mudam.
              </p>
            </>
          )
        }
      </EstadoConsulta>

      <Sheet
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao?.modo === 'editar' ? 'Editar regra' : 'Nova regra'}
      >
        {edicao && (
          <FormRegra
            key={edicao.modo === 'editar' ? edicao.regra.id : 'nova'}
            mapa={mapa}
            regra={edicao.modo === 'editar' ? edicao.regra : undefined}
            prioridadeNova={prioridadeDaNova(regras)}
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
