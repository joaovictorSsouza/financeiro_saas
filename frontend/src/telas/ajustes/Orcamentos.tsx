import { PiggyBank, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useOrcamentos, type OrcamentoDoMes } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { useMes } from '@/estado/useMes';
import { formatarCentavos, somarCentavos } from '@/lib/dinheiro';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta, Vazio } from '@/ui/Estados';
import { LinhaOrcamento } from '@/ui/LinhaOrcamento';
import { MesSeletor } from '@/ui/MesSeletor';
import { Sheet } from '@/ui/Sheet';

import { FormOrcamento, type AcaoOrcamento } from './FormOrcamento';

type Edicao = { modo: 'novo' } | { modo: 'editar'; orcamento: OrcamentoDoMes } | null;

function mensagem(acao: AcaoOrcamento, repetidos: number): string {
  const base = {
    criado: 'Orçamento criado',
    salvo: 'Orçamento salvo',
    apagado: 'Orçamento apagado',
  }[acao];
  if (repetidos === 0) return `${base}.`;
  return `${base} e repetido em ${String(repetidos)} ${repetidos === 1 ? 'mês' : 'meses'}.`;
}

/** Limites mensais por categoria de gasto no mês selecionado, com realizado e previsto. */
export function Orcamentos() {
  const { mes } = useMes();
  const consulta = useOrcamentos(mes);
  const { mapa } = useMapaCategorias();
  const avisar = useAvisar();
  const [edicao, setEdicao] = useState<Edicao>(null);
  const jaOrcadas = useMemo(
    () => new Set((consulta.data ?? []).map((o) => o.categoria)),
    [consulta.data],
  );

  return (
    <>
      <Cabecalho
        titulo="Orçamentos"
        voltarPara="/ajustes"
        direita={
          <BotaoIcone rotulo="Novo orçamento" onClick={() => setEdicao({ modo: 'novo' })}>
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <MesSeletor compacto className="self-start" />
      <EstadoConsulta consulta={consulta}>
        {(orcamentos) => {
          if (orcamentos.length === 0) {
            return (
              <Vazio
                icone={<PiggyBank className="size-6" />}
                titulo="Nenhum orçamento neste mês"
                descricao="Defina quanto quer gastar por categoria e acompanhe o realizado e o previsto."
                acao={
                  <Botao larguraTotal onClick={() => setEdicao({ modo: 'novo' })}>
                    Criar orçamento
                  </Botao>
                }
              />
            );
          }
          const limite = somarCentavos(orcamentos.map((o) => o.limite_centavos));
          const gasto = somarCentavos(orcamentos.map((o) => o.gasto_centavos));
          const previsto = somarCentavos(orcamentos.map((o) => o.previsto_centavos));
          return (
            <>
              <section className="flex flex-col gap-1 rounded-cartao bg-cartao p-4">
                <span className="text-xs text-secundario">Gasto nas categorias orçadas</span>
                <span className="truncate num text-[22px] font-semibold">
                  {formatarCentavos(gasto)}{' '}
                  <span className="text-sm font-normal text-secundario">
                    de {formatarCentavos(limite)}
                  </span>
                </span>
                {previsto > 0 && (
                  <span className="truncate text-xs text-secundario">
                    + <span className="num">{formatarCentavos(previsto)}</span> previsto até o fim
                    do mês
                  </span>
                )}
              </section>
              <ul
                aria-label="Orçamentos do mês"
                className="flex flex-col divide-y divide-divisoria rounded-item bg-cartao px-3.5"
              >
                {orcamentos.map((o) => (
                  <li key={o.orcamento}>
                    <button
                      type="button"
                      onClick={() => setEdicao({ modo: 'editar', orcamento: o })}
                      className="flex w-full flex-col py-3.5 text-left"
                    >
                      <LinhaOrcamento orcamento={o} corCategoria={mapa.cor(o.categoria)} />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="px-1 text-xs text-secundario">
                A barra clara é o previsto: agendados e contas fixas ainda não pagas. A cor muda com
                o gasto realizado: a partir de 80% e ao passar do limite.
              </p>
            </>
          );
        }}
      </EstadoConsulta>

      <Sheet
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao?.modo === 'editar' ? 'Editar orçamento' : 'Novo orçamento'}
      >
        {edicao && (
          <FormOrcamento
            key={edicao.modo === 'editar' ? edicao.orcamento.orcamento : `novo-${mes}`}
            mapa={mapa}
            mes={mes}
            orcamento={edicao.modo === 'editar' ? edicao.orcamento : undefined}
            jaOrcadas={jaOrcadas}
            aoConcluir={(acao, repetidos) => {
              avisar({ mensagem: mensagem(acao, repetidos) });
              setEdicao(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
