import { Plus, Repeat } from 'lucide-react';
import { useState } from 'react';

import { useRecorrencias, type Recorrencia } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { formatarCentavos } from '@/lib/dinheiro';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta, Vazio } from '@/ui/Estados';
import { ItemLista, Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { FormRecorrencia } from './FormRecorrencia';
import { MENSAGENS_RECORRENCIA } from './mensagens';

/** Todas as contas e receitas fixas (inclusive as desativadas e as que já terminaram). */
export function ContasFixas() {
  const consulta = useRecorrencias();
  const { mapa } = useMapaCategorias();
  const avisar = useAvisar();
  const [edicao, setEdicao] = useState<Recorrencia | 'nova' | null>(null);

  const secao = (titulo: string, itens: Recorrencia[]) =>
    itens.length > 0 && (
      <>
        <h2 className="px-1 pt-1 text-xs text-secundario">{titulo}</h2>
        <Lista aria-label={titulo}>
          {itens.map((r) => (
            <ItemLista
              key={r.id}
              aoTocar={() => setEdicao(r)}
              esmaecido={r.ativa === false}
              inicio={
                <AvatarCategoria categoria={mapa.buscar(r.categoria)} cor={mapa.cor(r.categoria)} />
              }
              titulo={r.nome}
              subtitulo={[
                `todo dia ${r.dia_do_mes}`,
                r.total_parcelas ? `${r.total_parcelas} parcelas` : null,
                r.fim ? `até ${r.fim.split('-').reverse().slice(1).join('/')}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              fim={
                <span
                  className={`num text-sm font-semibold ${r.tipo === 'receita' ? 'text-destaque' : ''}`}
                >
                  {formatarCentavos(r.valor_previsto_centavos)}
                </span>
              }
            />
          ))}
        </Lista>
      </>
    );

  return (
    <>
      <Cabecalho
        titulo="Fixas"
        voltarPara="/contas"
        direita={
          <BotaoIcone rotulo="Nova conta ou receita fixa" onClick={() => setEdicao('nova')}>
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <EstadoConsulta consulta={consulta}>
        {(recorrencias) => {
          if (recorrencias.length === 0) {
            return (
              <Vazio
                icone={<Repeat className="size-6" />}
                titulo="Nenhuma conta fixa"
                descricao="Cadastre o que entra e sai todo mês."
                acao={
                  <Botao larguraTotal onClick={() => setEdicao('nova')}>
                    Cadastrar
                  </Botao>
                }
              />
            );
          }
          const ativas = recorrencias.filter((r) => r.ativa !== false);
          return (
            <>
              {secao(
                'Contas a pagar',
                ativas.filter((r) => r.tipo !== 'receita'),
              )}
              {secao(
                'Receitas',
                ativas.filter((r) => r.tipo === 'receita'),
              )}
              {secao(
                'Desativadas',
                recorrencias.filter((r) => r.ativa === false),
              )}
            </>
          );
        }}
      </EstadoConsulta>

      <Sheet
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao === 'nova' ? 'Nova conta ou receita fixa' : 'Editar'}
      >
        {edicao && (
          <FormRecorrencia
            key={edicao === 'nova' ? 'nova' : edicao.id}
            recorrencia={edicao === 'nova' ? undefined : edicao}
            aoConcluir={(_r, acao) => {
              setEdicao(null);
              avisar({ mensagem: MENSAGENS_RECORRENCIA[acao] });
            }}
          />
        )}
      </Sheet>
    </>
  );
}
