import { CalendarDays, Check, ChevronRight, Plus, Repeat } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import {
  useContas,
  useOcorrencias,
  useRecorrencias,
  type Ocorrencia,
  type Recorrencia,
} from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMes } from '@/estado/useMes';
import { diaMes, diasEntre, hojeISO, prazoVencimento } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { nomeDoMes, partesDoMes } from '@/lib/mes';
import { ehAgendada, ehAtrasada, ehPaga, resumirContasDoMes } from '@/lib/ocorrencias';
import { BarraProgresso } from '@/ui/BarraProgresso';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { cx } from '@/ui/classes';
import { EsqueletoLista, EstadoConsulta, Vazio } from '@/ui/Estados';
import { MesSeletor } from '@/ui/MesSeletor';
import { Segmentado } from '@/ui/Segmentado';
import { Sheet } from '@/ui/Sheet';

import { FormRecorrencia } from './FormRecorrencia';
import { Desmarcar, MarcarPaga } from './MarcarPaga';
import { MENSAGENS_RECORRENCIA } from './mensagens';

type Painel =
  | { tipo: 'nova' }
  | { tipo: 'editar'; recorrencia: Recorrencia }
  | { tipo: 'marcar'; ocorrencia: Ocorrencia }
  | { tipo: 'desmarcar'; ocorrencia: Ocorrencia }
  | null;

const TITULOS = {
  nova: 'Nova conta ou receita fixa',
  editar: 'Editar',
  marcar: 'Marcar como paga',
  desmarcar: 'Desmarcar',
};

/** Contas do mês (docs/design/telas/Contas.dc.html): o que falta pagar e o que já foi pago. */
export function ContasDoMes() {
  const { mes } = useMes();
  const consulta = useOcorrencias(mes);
  const { data: recorrencias = [] } = useRecorrencias();
  const { data: contas = [] } = useContas();
  const avisar = useAvisar();
  const [aba, setAba] = useState<'a-pagar' | 'pagas'>('a-pagar');
  const [painel, setPainel] = useState<Painel>(null);
  const fechar = () => setPainel(null);

  const editarRecorrencia = (o: Ocorrencia) => {
    const recorrencia = recorrencias.find((r) => r.id === o.recorrencia);
    if (recorrencia) setPainel({ tipo: 'editar', recorrencia });
  };
  const alternar = (o: Ocorrencia) =>
    setPainel(ehPaga(o) ? { tipo: 'desmarcar', ocorrencia: o } : { tipo: 'marcar', ocorrencia: o });

  const tituloPainel =
    painel?.tipo === 'marcar' && painel.ocorrencia.tipo === 'receita'
      ? 'Marcar como recebida'
      : painel
        ? TITULOS[painel.tipo]
        : '';

  return (
    <>
      <Cabecalho
        titulo="Contas do mês"
        direita={
          <BotaoIcone
            rotulo="Nova conta ou receita fixa"
            onClick={() => setPainel({ tipo: 'nova' })}
          >
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <MesSeletor compacto className="-mt-3 self-start px-1" />

      <EstadoConsulta
        consulta={consulta}
        carregando={
          <EsqueletoLista rotulo="Carregando as contas do mês" resumo="h-[120px]" linhas={5} />
        }
      >
        {(ocorrencias) => {
          if (ocorrencias.length === 0) {
            return (
              <Vazio
                icone={<CalendarDays className="size-6" />}
                titulo="Nenhuma conta fixa neste mês"
                descricao="Cadastre aluguel, luz, internet e salário. Todo mês o app mostra o que falta pagar e prevê o saldo do fim do mês."
                acao={
                  <Botao larguraTotal onClick={() => setPainel({ tipo: 'nova' })}>
                    Cadastrar conta fixa
                  </Botao>
                }
              />
            );
          }
          const resumo = resumirContasDoMes(ocorrencias);
          const lista = aba === 'a-pagar' ? resumo.aPagar : resumo.pagas;
          return (
            <>
              <section className="flex flex-col gap-2.5 rounded-cartao bg-cartao p-4">
                <div className="flex justify-between text-xs text-secundario">
                  <span>
                    {nomeDoMes(partesDoMes(mes).mes)} · {resumo.quantidade}{' '}
                    {resumo.quantidade === 1 ? 'conta' : 'contas'}
                  </span>
                  <span>{resumo.percentualPago}% pago</span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="num text-[26px] font-semibold">
                    {formatarCentavos(resumo.aPagarCentavos)}{' '}
                    <span className="text-[13px] font-medium text-secundario">a pagar</span>
                  </span>
                  <span className="num text-[13px] text-secundario">
                    de {formatarCentavos(resumo.totalCentavos)}
                  </span>
                </div>
                <BarraProgresso percentual={resumo.percentualPago} rotulo="Contas pagas no mês" />
                {resumo.receitas.length > 0 && (
                  <div className="flex flex-col border-t border-divisoria pt-1.5">
                    <span className="pt-1 text-xs text-secundario">Receitas do mês</span>
                    {resumo.receitas.map((r) => (
                      <LinhaReceita
                        key={r.id}
                        ocorrencia={r}
                        aoAlternar={() => alternar(r)}
                        aoEditar={() => editarRecorrencia(r)}
                      />
                    ))}
                  </div>
                )}
              </section>

              <Segmentado
                rotulo="Mostrar"
                valor={aba}
                aoMudar={setAba}
                opcoes={[
                  { valor: 'a-pagar', rotulo: `A pagar (${resumo.aPagar.length})` },
                  { valor: 'pagas', rotulo: `Pagas (${resumo.pagas.length})` },
                ]}
              />

              {lista.length === 0 ? (
                <p className="rounded-item bg-cartao px-4 py-6 text-center text-sm text-secundario">
                  {aba === 'a-pagar' ? 'Tudo pago neste mês. 🎉' : 'Nenhuma conta paga ainda.'}
                </p>
              ) : (
                <ul className="divide-y divide-divisoria rounded-item bg-cartao px-3.5 py-1">
                  {lista.map((o) => (
                    <LinhaConta
                      key={o.id}
                      ocorrencia={o}
                      aoAlternar={() => alternar(o)}
                      aoEditar={() => editarRecorrencia(o)}
                    />
                  ))}
                </ul>
              )}
            </>
          );
        }}
      </EstadoConsulta>

      <Link
        to="/contas/fixas"
        className="flex min-h-12 items-center justify-between rounded-item bg-cartao px-4 text-sm"
      >
        <span className="flex items-center gap-3">
          <Repeat aria-hidden className="size-5 text-secundario" />
          Contas e receitas fixas
        </span>
        <ChevronRight aria-hidden className="size-5 text-secundario" />
      </Link>

      <Sheet aberto={painel !== null} aoFechar={fechar} titulo={tituloPainel}>
        {painel?.tipo === 'nova' && (
          <FormRecorrencia
            aoConcluir={(_r, acao) => {
              fechar();
              avisar({ mensagem: MENSAGENS_RECORRENCIA[acao] });
            }}
          />
        )}
        {painel?.tipo === 'editar' && (
          <FormRecorrencia
            key={painel.recorrencia.id}
            recorrencia={painel.recorrencia}
            aoConcluir={(_r, acao) => {
              fechar();
              avisar({ mensagem: MENSAGENS_RECORRENCIA[acao] });
            }}
          />
        )}
        {painel?.tipo === 'marcar' && (
          <MarcarPaga
            key={painel.ocorrencia.id}
            ocorrencia={painel.ocorrencia}
            recorrencia={recorrencias.find((r) => r.id === painel.ocorrencia.recorrencia)}
            contas={contas}
            aoConcluir={fechar}
          />
        )}
        {painel?.tipo === 'desmarcar' && (
          <Desmarcar
            key={painel.ocorrencia.id}
            ocorrencia={painel.ocorrencia}
            aoConcluir={fechar}
          />
        )}
      </Sheet>
    </>
  );
}

function Marcador({
  ocorrencia: o,
  aoAlternar,
}: {
  ocorrencia: Ocorrencia;
  aoAlternar: () => void;
}) {
  const paga = ehPaga(o);
  const receita = o.tipo === 'receita';
  return (
    <button
      type="button"
      onClick={aoAlternar}
      aria-label={
        paga ? `Desmarcar ${o.nome}` : `Marcar ${o.nome} como ${receita ? 'recebida' : 'paga'}`
      }
      className="-ml-2 flex size-11 shrink-0 items-center justify-center"
    >
      {paga ? (
        <span className="flex size-6 items-center justify-center rounded-full bg-destaque">
          <Check aria-hidden className="size-3.5 text-fundo" strokeWidth={3} />
        </span>
      ) : (
        <span
          className={cx(
            'size-6 rounded-full border-2',
            !receita && (ehAtrasada(o) || diasEntre(hojeISO(), o.vencimento) <= 1)
              ? 'border-despesa'
              : 'border-mudo',
          )}
        />
      )}
    </button>
  );
}

function subtitulo(o: Ocorrencia): { texto: string; urgente: boolean } {
  if (ehPaga(o)) {
    const verbo = ehAgendada(o) ? 'agendado' : o.tipo === 'receita' ? 'recebido' : 'pago';
    const quando = o.paga_em ? `${verbo} ${diaMes(o.paga_em)}` : verbo;
    const origem = o.transacao
      ? o.casamento_automatico
        ? ' · encontrado no extrato'
        : ' · lançado'
      : '';
    return { texto: quando + origem, urgente: false };
  }
  // Receita ainda não recebida não é "urgente": só mostra a data prevista.
  if (o.tipo === 'receita') return { texto: `previsto ${diaMes(o.vencimento)}`, urgente: false };
  const dias = diasEntre(hojeISO(), o.vencimento);
  if (dias <= 1) {
    return { texto: `${prazoVencimento(o.vencimento)}, ${diaMes(o.vencimento)}`, urgente: true };
  }
  return {
    texto: `${o.tipo === 'receita' ? 'previsto' : 'vence'} ${diaMes(o.vencimento)}`,
    urgente: false,
  };
}

function LinhaConta({
  ocorrencia: o,
  aoAlternar,
  aoEditar,
}: {
  ocorrencia: Ocorrencia;
  aoAlternar: () => void;
  aoEditar: () => void;
}) {
  const { texto, urgente } = subtitulo(o);
  return (
    <li className="flex min-h-16 items-center gap-3">
      <Marcador ocorrencia={o} aoAlternar={aoAlternar} />
      <button
        type="button"
        onClick={aoEditar}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm">{o.nome}</span>
          <span className={cx('text-[11px]', urgente ? 'text-despesa' : 'text-secundario')}>
            {texto}
          </span>
        </span>
        <span
          className={cx(
            'shrink-0 num text-sm font-semibold',
            ehPaga(o) && 'font-normal text-secundario',
          )}
        >
          {formatarCentavos(o.valor_centavos)}
        </span>
      </button>
    </li>
  );
}

function LinhaReceita({
  ocorrencia: o,
  aoAlternar,
  aoEditar,
}: {
  ocorrencia: Ocorrencia;
  aoAlternar: () => void;
  aoEditar: () => void;
}) {
  const { texto } = subtitulo(o);
  return (
    <div className="flex min-h-12 items-center gap-2 text-xs">
      <Marcador ocorrencia={o} aoAlternar={aoAlternar} />
      <button
        type="button"
        onClick={aoEditar}
        className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 text-left"
      >
        {/* O status fica embaixo do nome (e não ao lado do valor), para a linha caber na tela. */}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm">{o.nome}</span>
          <span className="truncate text-secundario">{texto}</span>
        </span>
        <span className="shrink-0 num font-semibold text-destaque">
          {formatarCentavos(o.valor_centavos, { compacto: true })}
        </span>
      </button>
    </div>
  );
}
