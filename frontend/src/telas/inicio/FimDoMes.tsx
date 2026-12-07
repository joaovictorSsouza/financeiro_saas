import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Info, TriangleAlert, Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import {
  consultas,
  useContas,
  useOcorrencias,
  useRecorrencias,
  type Conta,
  type FimDoMes,
  type Resumo,
} from '@/api/consultas';
import { contasAtivas, ehCartao } from '@/lib/contas';
import { linhasDoDetalhamento } from '@/lib/dashboard';
import { dataCurta } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { mesDaData, nomeDoMes, partesDoMes, rotuloMesCurto, type Mes } from '@/lib/mes';
import {
  ROTULO_GRUPO,
  seloDaPosicao,
  temContaDeCaixa,
  textoFaltam,
  type GrupoPosicao,
  type Posicao,
} from '@/lib/posicao';
import { tamanhoPorComprimento } from '@/lib/tamanhoTexto';
import { AjustarSaldo } from '@/telas/contas/AjustarSaldo';
import { PagarFatura } from '@/telas/contas/PagarFatura';
import { MarcarPaga } from '@/telas/contas-do-mes/MarcarPaga';
import { Botao } from '@/ui/Botao';
import { cx } from '@/ui/classes';
import { Carregando, EstadoConsulta } from '@/ui/Estados';
import { Sheet } from '@/ui/Sheet';

const comSinal = (c: number) => formatarCentavos(c, { sinal: c > 0 ? 'sempre' : 'auto' });

function nomeMes(mes: Mes) {
  return nomeDoMes(partesDoMes(mes).mes).toLowerCase();
}

/** O que o painel mostra: o detalhamento, o "Ajustar saldo" (de uma conta ou para escolher),
 * o "Pagar fatura" ou o "Marcar como paga". */
type Painel =
  | { tela: 'detalhe' }
  | { tela: 'ajustar'; conta: string | null }
  | { tela: 'pagar'; conta: string }
  | { tela: 'marcar'; ocorrencia: string; mes: string };

const classesValorGrande = (texto: string) =>
  // "−R$ 1.234.567,89" em 40 px passa da largura do iPhone: a fonte diminui.
  tamanhoPorComprimento(
    texto,
    [
      [12, 'text-[40px]'],
      [15, 'text-[34px]'],
    ],
    'text-[28px]',
  );

/**
 * Card principal do Início ("quanto posso gastar de verdade"; definições no CLAUDE.md).
 * - Mês atual: "Disponível" = na conta hoje − já reservado. Embaixo, o que vai entrar e o
 *   fim do mês projetado. Negativo: em vermelho, com quanto falta.
 * - Mês futuro: "Fim de <mês> projetado" = início + a receber − já reservado.
 * - Mês passado: o saldo real no último dia, com o detalhamento.
 * Um toque abre o que entrou no cálculo.
 */
export function CartaoFimDoMes({ resumo, mes }: { resumo: Resumo; mes: Mes }) {
  const [painel, setPainel] = useState<Painel | null>(null);
  const { data: contas } = useContas();
  const p = resumo.posicao;
  const fechar = () => setPainel(null);

  if (contas && !temContaDeCaixa(contas)) return <SemContaDeCaixa />;

  const caixa = contasAtivas(contas ?? []).filter((c) => !ehCartao(c) && c.manual);
  const abrirAjuste = () =>
    setPainel({ tela: 'ajustar', conta: caixa.length === 1 ? (caixa[0]?.id ?? null) : null });

  return (
    <>
      {p.tipo === 'atual' ? (
        <CardAtual
          p={p}
          mes={mes}
          aoAbrir={() => setPainel({ tela: 'detalhe' })}
          aoAjustar={abrirAjuste}
        />
      ) : (
        <CardOutroMes resumo={resumo} mes={mes} aoAbrir={() => setPainel({ tela: 'detalhe' })} />
      )}
      <Sheet
        aberto={painel !== null}
        aoFechar={fechar}
        titulo={painel ? tituloDoPainel(painel, p, mes) : ''}
      >
        {painel && (
          <ConteudoPainel painel={painel} mes={mes} aoTrocar={setPainel} aoFechar={fechar} />
        )}
      </Sheet>
    </>
  );
}

function tituloDoPainel(painel: Painel, p: Posicao, mes: Mes): string {
  if (painel.tela === 'ajustar') return 'Ajustar saldo';
  if (painel.tela === 'pagar') return 'Pagar fatura';
  if (painel.tela === 'marcar') return 'Marcar como paga';
  if (p.tipo === 'passado') return `Fim de ${nomeMes(mes)}`;
  return p.tipo === 'atual' ? 'O que entrou no cálculo' : `O que entra no fim de ${nomeMes(mes)}`;
}

function SemContaDeCaixa() {
  return (
    <section
      aria-label="Disponível"
      className="flex flex-col gap-3 rounded-destaque bg-cartao p-5 text-texto"
    >
      <span className="flex items-center gap-2 text-[13px] font-semibold">
        <Wallet aria-hidden className="size-4 text-destaque" />
        Quanto você pode gastar
      </span>
      <p className="text-sm text-secundario">
        Cadastre a conta onde fica o seu dinheiro (corrente, poupança ou carteira) e informe o saldo
        de hoje para ver o que está disponível de verdade.
      </p>
      <Link
        to="/ajustes/contas"
        className="rounded-botao flex min-h-11 items-center justify-center bg-destaque px-4 text-sm font-semibold text-fundo"
      >
        Cadastrar conta e informar o saldo
      </Link>
    </section>
  );
}

function CardAtual({
  p,
  mes,
  aoAbrir,
  aoAjustar,
}: {
  p: Posicao;
  mes: Mes;
  aoAbrir: () => void;
  aoAjustar: () => void;
}) {
  const disponivel = p.disponivel ?? 0;
  const negativo = disponivel < 0;
  const faltam = textoFaltam(disponivel);
  const valor = formatarCentavos(disponivel);
  return (
    <section
      aria-label="Disponível"
      className={cx(
        'relative flex flex-col gap-3 rounded-destaque p-5 text-fundo',
        negativo ? 'bg-despesa' : 'bg-destaque',
      )}
    >
      <button
        type="button"
        onClick={aoAbrir}
        aria-label={`Disponível: ${valor}. Ver o que entrou no cálculo`}
        className="absolute inset-0 rounded-destaque"
      />
      <div className="pointer-events-none flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">Disponível</span>
        <span className="shrink-0 rounded-full bg-fundo/12 px-2 py-1 text-[11px]">
          {seloDaPosicao(p)}
        </span>
      </div>
      <span
        className={cx(
          'pointer-events-none max-w-full num leading-none font-bold tracking-tight [overflow-wrap:anywhere]',
          classesValorGrande(valor),
        )}
      >
        {valor}
      </span>
      {faltam && (
        <p role="alert" className="pointer-events-none -mt-1 text-[13px] font-semibold">
          {faltam}
        </p>
      )}
      <p className="pointer-events-none -mt-1 text-[12px]">
        Na conta hoje: <span className="num">{formatarCentavos(p.saldo_atual)}</span> · Já
        reservado: <span className="num">{formatarCentavos(p.comprometido_total)}</span>
      </p>
      <dl
        aria-label="Projeção"
        className="pointer-events-none flex flex-col gap-1.5 border-t border-fundo/15 pt-3 text-[13px]"
      >
        <div className="flex items-baseline justify-between gap-3">
          <dt className="min-w-0">A receber</dt>
          <dd className="shrink-0 num">{comSinal(p.a_receber)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="min-w-0">Fim de {nomeMes(mes)} projetado</dt>
          <dd className="shrink-0 num font-semibold">{formatarCentavos(p.fim_do_mes_projetado)}</dd>
        </div>
      </dl>
      <div className="flex items-center justify-between gap-2">
        <span className="pointer-events-none flex items-center gap-1 text-[12px] font-semibold">
          Ver o que entrou no cálculo
          <ChevronRight aria-hidden className="size-4" />
        </span>
        <button
          type="button"
          onClick={aoAjustar}
          className="relative min-h-11 shrink-0 rounded-full bg-fundo/12 px-3 text-[12px] font-semibold"
        >
          Ajustar saldo
        </button>
      </div>
    </section>
  );
}

function CardOutroMes({ resumo, mes, aoAbrir }: { resumo: Resumo; mes: Mes; aoAbrir: () => void }) {
  const p = resumo.posicao;
  const passado = p.tipo === 'passado';
  const titulo = passado
    ? `Quanto sobrou no fim de ${nomeMes(mes)}`
    : `Fim de ${nomeMes(mes)} projetado`;
  const valor = formatarCentavos(p.fim_do_mes_projetado);
  const linhas = passado
    ? linhasDoDetalhamento(resumo.fim_do_mes).map((l) => ({
        ...l,
        texto: l.chave === 'inicio' ? formatarCentavos(l.valor) : comSinal(l.valor),
      }))
    : [
        {
          chave: 'inicio',
          rotulo: 'Saldo no início do mês (previsto)',
          valor: p.saldo_inicio,
          texto: formatarCentavos(p.saldo_inicio),
          destaque: false,
        },
        {
          chave: 'a-receber',
          rotulo: 'A receber',
          valor: p.a_receber,
          texto: comSinal(p.a_receber),
          destaque: false,
        },
        {
          chave: 'reservado',
          rotulo: 'Já reservado',
          valor: -p.comprometido_total,
          texto: comSinal(-p.comprometido_total),
          destaque: false,
        },
        ...(p.outros
          ? [
              {
                chave: 'outros',
                rotulo: 'Transferências entre suas contas',
                valor: p.outros,
                texto: comSinal(p.outros),
                destaque: false,
              },
            ]
          : []),
      ];

  return (
    <section
      aria-label={titulo}
      className="relative flex flex-col gap-3 rounded-destaque bg-destaque p-5 text-fundo"
    >
      <button
        type="button"
        onClick={aoAbrir}
        aria-label={`${titulo}: ${valor}. Ver o que entrou no cálculo`}
        className="absolute inset-0 rounded-destaque"
      />
      <div className="pointer-events-none flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{titulo}</span>
        <span className="shrink-0 rounded-full bg-fundo/12 px-2 py-1 text-[11px]">
          {seloDaPosicao(p)}
        </span>
      </div>
      <span
        className={cx(
          'pointer-events-none max-w-full num leading-none font-bold tracking-tight [overflow-wrap:anywhere]',
          classesValorGrande(valor),
        )}
      >
        {valor}
      </span>
      <dl
        aria-label="Detalhamento"
        className="pointer-events-none flex flex-col gap-1.5 border-t border-fundo/15 pt-3 text-[13px]"
      >
        {linhas.map((linha) => (
          <div
            key={linha.chave}
            className={cx(
              'flex items-baseline justify-between gap-3',
              linha.destaque && 'rounded-md bg-fundo/10 px-2 py-1 font-semibold',
            )}
          >
            <dt className="flex min-w-0 items-center gap-1.5">
              {linha.destaque && <TriangleAlert aria-hidden className="size-3.5" />}
              {linha.rotulo}
            </dt>
            <dd className="shrink-0 num">{linha.texto}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-fundo/15 pt-1.5 font-bold">
          <dt className="min-w-0">{passado ? 'Saldo no fim do mês' : 'Fim do mês projetado'}</dt>
          <dd className="shrink-0 num">{valor}</dd>
        </div>
      </dl>
      <span className="pointer-events-none flex items-center gap-1 text-[12px] font-semibold">
        Ver o que entrou no cálculo
        <ChevronRight aria-hidden className="size-4" />
      </span>
    </section>
  );
}

/** A projeção do fim dos próximos 3 meses; um toque leva ao mês. */
export function FaixaProximosMeses({
  resumo,
  aoEscolher,
}: {
  resumo: Resumo;
  aoEscolher: (mes: Mes) => void;
}) {
  if (resumo.proximos_meses.length === 0) return null;
  return (
    <section aria-label="Próximos meses" className="grid grid-cols-3 gap-2.5">
      {resumo.proximos_meses.map((m) => {
        const mes = mesDaData(m.mes);
        return (
          <button
            key={m.mes}
            type="button"
            onClick={() => aoEscolher(mes)}
            aria-label={`Fim de ${nomeMes(mes)}: ${formatarCentavos(m.saldo_fim)}`}
            className="flex min-h-11 flex-col items-start gap-0.5 rounded-cartao bg-cartao p-3 text-left"
          >
            <span className="text-[11px] text-secundario">fim de {rotuloMesCurto(mes)}</span>
            <span
              className={cx(
                'w-full truncate num text-[15px] font-semibold',
                m.saldo_fim < 0 && 'text-despesa',
              )}
            >
              {formatarCentavos(m.saldo_fim, { compacto: true })}
            </span>
          </button>
        );
      })}
    </section>
  );
}

function ConteudoPainel({
  painel,
  mes,
  aoTrocar,
  aoFechar,
}: {
  painel: Painel;
  mes: Mes;
  aoTrocar: (painel: Painel) => void;
  aoFechar: () => void;
}) {
  const { data: contas = [] } = useContas();
  const voltar = () => aoTrocar({ tela: 'detalhe' });

  if (painel.tela === 'pagar') {
    const cartao = contas.find((c) => c.id === painel.conta);
    return cartao ? <PagarFatura cartao={cartao} contas={contas} aoConcluir={voltar} /> : null;
  }
  if (painel.tela === 'ajustar') {
    const conta = contas.find((c) => c.id === painel.conta);
    if (conta) return <AjustarSaldo key={conta.id} conta={conta} aoConcluir={aoFechar} />;
    return (
      <EscolherConta
        contas={contas}
        aoEscolher={(id) => aoTrocar({ tela: 'ajustar', conta: id })}
      />
    );
  }
  if (painel.tela === 'marcar') {
    return (
      <MarcarDoPainel
        ocorrencia={painel.ocorrencia}
        mes={mesDaData(painel.mes)}
        contas={contas}
        aoConcluir={voltar}
      />
    );
  }
  return <DetalheFimDoMes mes={mes} contas={contas} aoTrocar={aoTrocar} aoFechar={aoFechar} />;
}

function EscolherConta({
  contas,
  aoEscolher,
}: {
  contas: Conta[];
  aoEscolher: (id: string) => void;
}) {
  const manuais = contasAtivas(contas).filter((c) => c.manual);
  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-sm text-secundario">Qual conta você quer ajustar?</p>
      <ul className="flex flex-col">
        {manuais.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => aoEscolher(c.id)}
              className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm"
            >
              <span className="min-w-0 truncate">{c.nome}</span>
              <span className="shrink-0 num text-secundario">
                {formatarCentavos(c.saldo_centavos ?? 0)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Marcar como paga" a partir do painel: sempre lança o pagamento, para o disponível não
 * mudar (o saldo e o comprometido caem juntos). */
function MarcarDoPainel({
  ocorrencia,
  mes,
  contas,
  aoConcluir,
}: {
  ocorrencia: string;
  mes: Mes;
  contas: Conta[];
  aoConcluir: () => void;
}) {
  const ocorrencias = useOcorrencias(mes);
  const { data: recorrencias = [] } = useRecorrencias();
  const encontrada = ocorrencias.data?.find((o) => o.id === ocorrencia);
  if (!encontrada) return <Carregando linhas={2} />;
  return (
    <MarcarPaga
      ocorrencia={encontrada}
      recorrencia={recorrencias.find((r) => r.id === encontrada.recorrencia)}
      contas={contas}
      aoConcluir={aoConcluir}
      sempreLancar
    />
  );
}

function DetalheFimDoMes({
  mes,
  contas,
  aoTrocar,
  aoFechar,
}: {
  mes: Mes;
  contas: Conta[];
  aoTrocar: (painel: Painel) => void;
  aoFechar: () => void;
}) {
  const consulta = useQuery(consultas.fimDoMes(mes));
  return (
    <EstadoConsulta consulta={consulta}>
      {(dados) => (
        <ConteudoDetalhe
          dados={dados}
          contas={contas}
          mes={mes}
          aoTrocar={aoTrocar}
          aoFechar={aoFechar}
        />
      )}
    </EstadoConsulta>
  );
}

type ItemDoGrupo = {
  chave: string;
  titulo: string;
  detalhe: string;
  valor: number;
  acao?: { rotulo: string; aoTocar: () => void } | undefined;
};

function ConteudoDetalhe({
  dados,
  contas,
  mes,
  aoTrocar,
  aoFechar,
}: {
  dados: FimDoMes;
  contas: Conta[];
  mes: Mes;
  aoTrocar: (painel: Painel) => void;
  aoFechar: () => void;
}) {
  const p = dados.posicao;
  const nomeConta = new Map(contas.map((c) => [c.id, c.nome]));
  const caixa = contasAtivas(contas).filter((c) => !ehCartao(c));
  const grupos: Record<GrupoPosicao, ItemDoGrupo[]> = {
    contas_do_mes: [],
    atrasadas: [],
    gastos_futuros: [],
    faturas: [],
    a_receber: [],
    outros: [],
  };
  for (const o of dados.ocorrencias) {
    const receita = o.tipo === 'receita';
    grupos[o.grupo].push({
      chave: o.ocorrencia,
      titulo: o.nome,
      detalhe: `${receita ? 'previsto' : o.atrasada_de_mes_anterior ? 'venceu' : 'vence'} ${dataCurta(o.vencimento)}`,
      valor: receita ? o.valor_centavos : -o.valor_centavos,
      acao: receita
        ? undefined
        : {
            rotulo: 'Marcar como paga',
            aoTocar: () =>
              aoTrocar({ tela: 'marcar', ocorrencia: o.ocorrencia, mes: o.mes_referencia }),
          },
    });
  }
  for (const t of dados.agendadas) {
    grupos[t.grupo].push({
      chave: t.transacao,
      titulo: t.descricao,
      detalhe: [dataCurta(t.data), nomeConta.get(t.conta), t.transferencia ? 'transferência' : null]
        .filter(Boolean)
        .join(' · '),
      valor: t.tipo === 'entrada' ? t.valor_centavos : -t.valor_centavos,
    });
  }
  for (const f of dados.faturas) {
    grupos.faturas.push({
      chave: `${f.conta}-${f.vencimento}`,
      titulo: f.nome,
      detalhe: `vence ${dataCurta(f.vencimento)}${f.dias_configurados ? '' : ' · sem dias do cartão: fim do mês'}`,
      valor: -f.valor_centavos,
      acao:
        f.valor_centavos > 0
          ? { rotulo: 'Pagar', aoTocar: () => aoTrocar({ tela: 'pagar', conta: f.conta }) }
          : undefined,
    });
  }

  if (p.tipo === 'passado') {
    return (
      <div className="flex flex-col gap-5">
        <p className="text-sm text-secundario">
          Mês fechado: o valor é o saldo real das suas contas (sem cartões) no último dia de{' '}
          {nomeMes(mes)}.
        </p>
        <AvisoInicioEstimado data={p.inicio_estimado_ate} />
        <LinkLancamentos aoFechar={aoFechar} />
      </div>
    );
  }

  const atual = p.tipo === 'atual';
  const reservados: GrupoPosicao[] = ['atrasadas', 'contas_do_mes', 'gastos_futuros', 'faturas'];

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-secundario">
        {atual
          ? 'Disponível é o que está na conta hoje menos o que você já vai pagar até o fim do mês. O que ainda vai entrar só conta no fim do mês projetado.'
          : `O fim de ${nomeMes(mes)} parte do fim projetado do mês anterior, mais o que vai entrar, menos o que vai sair.`}
      </p>
      <AvisoInicioEstimado data={p.inicio_estimado_ate} />

      {atual ? (
        <Secao titulo="Na conta hoje" total={p.saldo_atual} semSinal>
          {caixa.map((c) => (
            <Item
              key={c.id}
              titulo={c.nome}
              detalhe={c.data_ancora ? `saldo ajustado em ${dataCurta(c.data_ancora)}` : 'saldo'}
              valor={c.saldo_centavos ?? 0}
              semSinal
              acao={
                !c.manual
                  ? undefined
                  : { rotulo: 'Ajustar', aoTocar: () => aoTrocar({ tela: 'ajustar', conta: c.id }) }
              }
            />
          ))}
        </Secao>
      ) : (
        <Secao titulo="Saldo no início do mês (previsto)" total={p.saldo_inicio} semSinal />
      )}

      <Secao titulo="Já reservado" total={-p.comprometido_total}>
        {p.comprometido_total === 0 && (
          <li className="py-2 text-sm text-secundario">
            Nada a pagar até o fim do mês: tudo pago.
          </li>
        )}
      </Secao>
      {reservados.map((grupo) =>
        grupos[grupo].length > 0 ? (
          <Secao
            key={grupo}
            titulo={ROTULO_GRUPO[grupo]}
            total={-p.comprometido[grupo as keyof Posicao['comprometido']]}
            destaque={grupo === 'atrasadas'}
            subgrupo
          >
            {grupos[grupo].map((item) => (
              <Item key={item.chave} {...item} />
            ))}
          </Secao>
        ) : null,
      )}

      <Secao titulo="A receber" total={p.a_receber}>
        {grupos.a_receber.map((item) => (
          <Item key={item.chave} {...item} />
        ))}
        {grupos.a_receber.length === 0 && (
          <li className="py-2 text-sm text-secundario">Nada previsto para entrar.</li>
        )}
      </Secao>

      {grupos.outros.length > 0 && (
        <Secao titulo={ROTULO_GRUPO.outros} total={p.outros}>
          {grupos.outros.map((item) => (
            <Item key={item.chave} {...item} />
          ))}
        </Secao>
      )}

      <dl
        aria-label="Resultado"
        className="flex flex-col gap-1.5 rounded-item bg-elevado p-4 text-sm"
      >
        {atual && (
          <div className="flex items-baseline justify-between gap-3 font-semibold">
            <dt className="min-w-0">Disponível</dt>
            <dd className={cx('shrink-0 num', (p.disponivel ?? 0) < 0 && 'text-despesa')}>
              {formatarCentavos(p.disponivel ?? 0)}
            </dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="min-w-0">Fim de {nomeMes(mes)} projetado</dt>
          <dd className="shrink-0 num">{formatarCentavos(p.fim_do_mes_projetado)}</dd>
        </div>
      </dl>

      <LinkLancamentos aoFechar={aoFechar} />
    </div>
  );
}

function AvisoInicioEstimado({ data }: { data: string | null }) {
  if (!data) return null;
  return (
    <p className="flex gap-2 rounded-item bg-elevado p-3 text-[13px] text-secundario">
      <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        O saldo do início do mês foi reconstruído a partir dos lançamentos, voltando do saldo
        informado em {dataCurta(data)}. Ele só está certo se tudo desde o início do mês foi lançado.
      </span>
    </p>
  );
}

function LinkLancamentos({ aoFechar }: { aoFechar: () => void }) {
  return (
    <Link
      to="/transacoes"
      onClick={aoFechar}
      className="flex min-h-11 items-center justify-between rounded-item bg-elevado px-4 text-sm"
    >
      Lançamentos já feitos no mês
      <ChevronRight aria-hidden className="size-4 text-secundario" />
    </Link>
  );
}

function Secao({
  titulo,
  total,
  destaque,
  subgrupo,
  semSinal,
  children,
}: {
  titulo: string;
  total: number;
  destaque?: boolean;
  subgrupo?: boolean;
  semSinal?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={titulo}
      className={cx(
        'flex flex-col gap-1',
        subgrupo && '-mt-3 pl-3',
        destaque && 'rounded-item border border-alerta/40 bg-alerta/10 p-3',
      )}
    >
      <h3
        className={cx(
          'flex items-center justify-between gap-3',
          subgrupo ? 'text-xs text-secundario' : 'text-sm font-semibold',
        )}
      >
        <span
          className={cx(
            'flex min-w-0 items-center gap-1.5',
            destaque && 'font-semibold text-alerta',
          )}
        >
          {destaque && <TriangleAlert aria-hidden className="size-3.5" />}
          {titulo}
        </span>
        <span className="shrink-0 num">{semSinal ? formatarCentavos(total) : comSinal(total)}</span>
      </h3>
      {children && <ul className="flex flex-col">{children}</ul>}
    </section>
  );
}

function Item({
  titulo,
  detalhe,
  valor,
  acao,
  semSinal,
}: {
  titulo: string;
  detalhe: string;
  valor: number;
  acao?: { rotulo: string; aoTocar: () => void } | undefined;
  semSinal?: boolean;
}) {
  return (
    <li className="flex min-h-12 items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{titulo}</span>
        <span className="truncate text-[11px] text-secundario">{detalhe}</span>
      </span>
      <span className={cx('shrink-0 num text-sm', !semSinal && valor > 0 && 'text-destaque')}>
        {semSinal ? formatarCentavos(valor) : comSinal(valor)}
      </span>
      {acao && (
        <Botao variante="secundario" onClick={acao.aoTocar}>
          {acao.rotulo}
        </Botao>
      )}
    </li>
  );
}
