import { useQuery } from '@tanstack/react-query';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { consultas, useContas, type FimDoMes, type Resumo } from '@/api/consultas';
import { linhasDoDetalhamento, seloDoFimDoMes } from '@/lib/dashboard';
import { dataCurta } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { mesDaData, nomeDoMes, partesDoMes, rotuloMesCurto, type Mes } from '@/lib/mes';
import { tamanhoPorComprimento } from '@/lib/tamanhoTexto';
import { PagarFatura } from '@/telas/contas/PagarFatura';
import { Botao } from '@/ui/Botao';
import { cx } from '@/ui/classes';
import { EstadoConsulta } from '@/ui/Estados';
import { Sheet } from '@/ui/Sheet';

const comSinal = (c: number) => formatarCentavos(c, { sinal: c > 0 ? 'sempre' : 'auto' });

function nomeMes(mes: Mes) {
  return nomeDoMes(partesDoMes(mes).mes).toLowerCase();
}

/**
 * Card principal: quanto vou ter na conta (sem cartões) no fim do mês, depois de pagar
 * tudo, com o detalhamento. Mês passado: o saldo real no último dia. Um toque abre a lista
 * do que entrou no cálculo.
 */
export function CartaoFimDoMes({ resumo, mes }: { resumo: Resumo; mes: Mes }) {
  const [aberto, setAberto] = useState(false);
  const d = resumo.fim_do_mes;
  const real = d.tipo === 'real';
  const titulo = real
    ? `Quanto sobrou no fim de ${nomeMes(mes)}`
    : `Quanto vou ter no fim de ${nomeMes(mes)}`;
  const selo = seloDoFimDoMes(d);
  const linhas = linhasDoDetalhamento(d);

  return (
    <>
      <section
        aria-label={titulo}
        className="relative flex flex-col gap-3 rounded-destaque bg-destaque p-5 text-fundo"
      >
        <button
          type="button"
          onClick={() => setAberto(true)}
          aria-label={`${titulo}: ${formatarCentavos(d.saldo_fim)}. Ver o que entrou no cálculo`}
          className="absolute inset-0 rounded-destaque"
        />
        <div className="pointer-events-none flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold">{titulo}</span>
          <span className="shrink-0 rounded-full bg-fundo/12 px-2 py-1 text-[11px]">
            {selo === 'a pagar'
              ? `${formatarCentavos(d.a_pagar, { compacto: true })} a pagar`
              : selo}
          </span>
        </div>
        <span
          className={cx(
            'pointer-events-none max-w-full num leading-none font-bold tracking-tight [overflow-wrap:anywhere]',
            // "−R$ 1.234.567,89" em 40 px passa da largura do iPhone: a fonte diminui.
            tamanhoPorComprimento(
              formatarCentavos(d.saldo_fim),
              [
                [12, 'text-[40px]'],
                [15, 'text-[34px]'],
              ],
              'text-[28px]',
            ),
          )}
        >
          {formatarCentavos(d.saldo_fim)}
        </span>
        {!real && (
          <span className="pointer-events-none -mt-1 text-[12px]">
            Hoje: {formatarCentavos(resumo.saldo_atual)}
          </span>
        )}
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
              <dd className="shrink-0 num">
                {linha.chave === 'inicio' ? formatarCentavos(linha.valor) : comSinal(linha.valor)}
              </dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 border-t border-fundo/15 pt-1.5 font-bold">
            <dt className="min-w-0">{real ? 'Saldo no fim do mês' : 'Sobra no fim do mês'}</dt>
            <dd className="shrink-0 num">{formatarCentavos(d.saldo_fim)}</dd>
          </div>
        </dl>
        <span className="pointer-events-none flex items-center gap-1 text-[12px] font-semibold">
          Ver o que entrou no cálculo
          <ChevronRight aria-hidden className="size-4" />
        </span>
      </section>
      <Sheet
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={real ? `Fim de ${nomeMes(mes)}` : `O que entra no fim de ${nomeMes(mes)}`}
      >
        {aberto && <DetalheFimDoMes mes={mes} aoFechar={() => setAberto(false)} />}
      </Sheet>
    </>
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

function DetalheFimDoMes({ mes, aoFechar }: { mes: Mes; aoFechar: () => void }) {
  const consulta = useQuery(consultas.fimDoMes(mes));
  const { data: contas = [] } = useContas();
  const [pagando, setPagando] = useState<string | null>(null);
  const cartao = contas.find((c) => c.id === pagando);

  if (cartao) {
    return <PagarFatura cartao={cartao} contas={contas} aoConcluir={() => setPagando(null)} />;
  }
  return (
    <EstadoConsulta consulta={consulta}>
      {(dados) => (
        <ConteudoDetalhe dados={dados} mes={mes} aoPagar={setPagando} aoFechar={aoFechar} />
      )}
    </EstadoConsulta>
  );
}

function ConteudoDetalhe({
  dados,
  mes,
  aoPagar,
  aoFechar,
}: {
  dados: FimDoMes;
  mes: Mes;
  aoPagar: (conta: string) => void;
  aoFechar: () => void;
}) {
  const real = dados.detalhamento.tipo === 'real';
  const doMes = dados.ocorrencias.filter((o) => !o.atrasada_de_mes_anterior);
  const atrasadas = dados.ocorrencias.filter((o) => o.atrasada_de_mes_anterior);
  const totalAtrasadas = atrasadas.reduce(
    (t, o) => t + (o.tipo === 'receita' ? o.valor_centavos : -o.valor_centavos),
    0,
  );
  const nada =
    dados.agendadas.length === 0 && dados.ocorrencias.length === 0 && dados.faturas.length === 0;

  return (
    <div className="flex flex-col gap-5">
      {real ? (
        <p className="text-sm text-secundario">
          Mês fechado: o valor é o saldo real das suas contas (sem cartões) no último dia de{' '}
          {nomeMes(mes)}.
        </p>
      ) : (
        <p className="text-sm text-secundario">
          Saldo de hoje, mais o que ainda vai entrar, menos o que ainda vai sair até o fim do mês.
          Gastos no cartão saem no vencimento da fatura.
        </p>
      )}

      {atrasadas.length > 0 && (
        <Secao
          titulo="Atrasadas de meses anteriores"
          total={totalAtrasadas}
          destaque
          rotulo="Atrasadas de meses anteriores"
        >
          {atrasadas.map((o) => (
            <Item
              key={o.ocorrencia}
              titulo={o.nome}
              detalhe={`${o.tipo === 'receita' ? 'previsto' : 'venceu'} ${dataCurta(o.vencimento)}`}
              valor={o.tipo === 'receita' ? o.valor_centavos : -o.valor_centavos}
            />
          ))}
        </Secao>
      )}

      {dados.agendadas.length > 0 && (
        <Secao titulo="Lançamentos agendados" rotulo="Lançamentos agendados">
          {dados.agendadas.map((t) => (
            <Item
              key={t.transacao}
              titulo={t.descricao}
              detalhe={[dataCurta(t.data), t.transferencia ? 'transferência' : null]
                .filter(Boolean)
                .join(' · ')}
              valor={t.tipo === 'entrada' ? t.valor_centavos : -t.valor_centavos}
            />
          ))}
        </Secao>
      )}

      {doMes.length > 0 && (
        <Secao titulo="Contas e receitas previstas" rotulo="Contas e receitas previstas">
          {doMes.map((o) => (
            <Item
              key={o.ocorrencia}
              titulo={o.nome}
              detalhe={`${o.tipo === 'receita' ? 'previsto' : 'vence'} ${dataCurta(o.vencimento)}`}
              valor={o.tipo === 'receita' ? o.valor_centavos : -o.valor_centavos}
            />
          ))}
        </Secao>
      )}

      {dados.faturas.length > 0 && (
        <Secao titulo="Faturas do cartão" rotulo="Faturas do cartão">
          {dados.faturas.map((f) => (
            <li key={`${f.conta}-${f.vencimento}`} className="flex min-h-14 items-center gap-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{f.nome}</span>
                <span className="text-[11px] text-secundario">
                  vence {dataCurta(f.vencimento)}
                  {f.dias_configurados ? '' : ' · sem dias do cartão: fim do mês'}
                </span>
              </span>
              <span className="shrink-0 num text-sm">{comSinal(-f.valor_centavos)}</span>
              {f.valor_centavos > 0 && (
                <Botao variante="secundario" onClick={() => aoPagar(f.conta)}>
                  Pagar
                </Botao>
              )}
            </li>
          ))}
        </Secao>
      )}

      {!real && nada && (
        <p className="text-sm text-secundario">Nada previsto até o fim do mês: tudo pago.</p>
      )}

      <Link
        to="/transacoes"
        onClick={aoFechar}
        className="flex min-h-11 items-center justify-between rounded-item bg-elevado px-4 text-sm"
      >
        Lançamentos já feitos no mês
        <ChevronRight aria-hidden className="size-4 text-secundario" />
      </Link>
    </div>
  );
}

function Secao({
  titulo,
  rotulo,
  total,
  destaque,
  children,
}: {
  titulo: string;
  rotulo: string;
  total?: number;
  destaque?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={rotulo}
      className={cx(
        'flex flex-col gap-1',
        destaque && 'rounded-item border border-alerta/40 bg-alerta/10 p-3',
      )}
    >
      <h3 className="flex items-center justify-between text-xs text-secundario">
        <span className={cx(destaque && 'flex items-center gap-1.5 font-semibold text-alerta')}>
          {destaque && <TriangleAlert aria-hidden className="size-3.5" />}
          {titulo}
        </span>
        {total !== undefined && <span className="num font-semibold">{comSinal(total)}</span>}
      </h3>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}

function Item({ titulo, detalhe, valor }: { titulo: string; detalhe: string; valor: number }) {
  return (
    <li className="flex min-h-12 items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{titulo}</span>
        <span className="text-[11px] text-secundario">{detalhe}</span>
      </span>
      <span className={cx('shrink-0 num text-sm', valor > 0 && 'text-destaque')}>
        {comSinal(valor)}
      </span>
    </li>
  );
}
