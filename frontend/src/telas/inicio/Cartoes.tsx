import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';

import type { Esquemas } from '@/api/cliente';
import type { EvolucaoMes, Resumo } from '@/api/consultas';
import { COR_SEM_CATEGORIA, type MapaCategorias } from '@/lib/categorias';
import { alertasVisiveis, corDoOrcamento, textoComparacao } from '@/lib/dashboard';
import { diaMes, diasEntre, hojeISO, lerData, prazoVencimento } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { agruparMenores, percentualInteiro } from '@/lib/graficos';
import { mesDaData, nomeDoMes, partesDoMes, rotuloMesCurto, somarMeses, type Mes } from '@/lib/mes';
import { BarraProgresso } from '@/ui/BarraProgresso';
import { Cartao } from '@/ui/Cartao';
import { cx } from '@/ui/classes';
import { BarrasMensais, Rosca, type FatiaRosca } from '@/ui/Graficos';

const brl = (c: number) => formatarCentavos(c);
const brlCompacto = (c: number) => formatarCentavos(c, { compacto: true });
const menos = (c: number) => (c === 0 ? brlCompacto(0) : formatarCentavos(-c, { compacto: true }));

/** Cartão verde: saldo previsto no fim do mês (ou o resultado, em meses passados). */
export function CartaoDestaque({ resumo, contasAPagar }: { resumo: Resumo; contasAPagar: number }) {
  const previsto = resumo.saldo_previsto_fim_mes;
  const passado = previsto === null;
  const resultado = resumo.receitas_mes - resumo.despesas_mes;
  return (
    <section
      aria-label={passado ? 'Resultado do mês' : 'Saldo previsto no fim do mês'}
      className="flex flex-col gap-3.5 rounded-destaque bg-destaque p-5 text-fundo"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">
          {passado ? 'Resultado do mês' : 'Saldo previsto no fim do mês'}
        </span>
        {!passado && (
          <span className="rounded-full bg-fundo/12 px-2 py-1 text-[11px]">
            {contasAPagar === 0
              ? 'Tudo pago'
              : `${contasAPagar} ${contasAPagar === 1 ? 'conta' : 'contas'} a pagar`}
          </span>
        )}
      </div>
      <span className="num text-[40px] leading-none font-bold tracking-tight">
        {passado
          ? formatarCentavos(resultado, { sinal: resultado > 0 ? 'sempre' : 'auto' })
          : brl(previsto)}
      </span>
      <div className="grid grid-cols-3 gap-2 border-t border-fundo/15 pt-3 text-[11px]">
        {passado ? (
          <>
            <Valor rotulo="Receitas" valor={brlCompacto(resumo.receitas_mes)} />
            <Valor rotulo="Despesas" valor={menos(resumo.despesas_mes)} />
            <Valor rotulo="Saldo hoje" valor={brlCompacto(resumo.saldo_atual)} />
          </>
        ) : (
          <>
            <Valor rotulo="Saldo hoje" valor={brl(resumo.saldo_atual)} />
            <Valor rotulo="Contas" valor={menos(resumo.contas_a_pagar)} />
            <Valor rotulo="Fatura" valor={menos(resumo.fatura_cartao)} />
          </>
        )}
      </div>
      {!passado && resumo.receitas_a_receber > 0 && (
        <span className="-mt-1.5 text-[11px]">
          Inclui {brlCompacto(resumo.receitas_a_receber)} a receber.
        </span>
      )}
    </section>
  );
}

function Valor({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span>{rotulo}</span>
      <span className="truncate num text-sm font-semibold">{valor}</span>
    </div>
  );
}

export function CartaoAlertas({ alertas }: { alertas: Esquemas['Alerta'][] }) {
  const visiveis = alertasVisiveis(alertas);
  if (visiveis.length === 0) return null;
  return (
    <section aria-label="Alertas" className="flex flex-col gap-2">
      {visiveis.map((alerta, i) => {
        const conteudo = (
          <>
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-alerta" />
            <span className="flex-1">{alerta.mensagem}</span>
          </>
        );
        const classes =
          'flex gap-2.5 rounded-item border border-alerta/30 bg-alerta/10 p-3.5 text-left text-[13px]';
        return alerta.transacao ? (
          <Link key={i} to={`/transacoes?editar=${alerta.transacao}`} className={classes}>
            {conteudo}
          </Link>
        ) : (
          <div key={i} className={classes}>
            {conteudo}
          </div>
        );
      })}
    </section>
  );
}

export function CartoesReceitasDespesas({ resumo, mes }: { resumo: Resumo; mes: Mes }) {
  const anterior = nomeDoMes(partesDoMes(somarMeses(mes, -1)).mes);
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <div className="flex flex-col gap-1.5 rounded-cartao bg-cartao p-4">
        <span className="text-xs text-secundario">Receitas</span>
        <span className="truncate num text-[22px] font-semibold text-destaque">
          {brlCompacto(resumo.receitas_mes)}
        </span>
        <span className="text-[11px] text-secundario">
          {textoComparacao(resumo.comparacao_mes_anterior.receitas, anterior)}
        </span>
      </div>
      <div className="flex flex-col gap-1.5 rounded-cartao bg-cartao p-4">
        <span className="text-xs text-secundario">Despesas</span>
        <span className="truncate num text-[22px] font-semibold text-despesa">
          {brlCompacto(resumo.despesas_mes)}
        </span>
        <span className="text-[11px] text-secundario">
          {textoComparacao(resumo.comparacao_mes_anterior.despesas, anterior)}
        </span>
      </div>
    </div>
  );
}

type GastoCategoria = Esquemas['GastoCategoria'] & { agrupado?: boolean };

function linkCategoria(g: GastoCategoria): string {
  if (g.agrupado) return '/transacoes';
  return g.categoria ? `/transacoes?categoria=${g.categoria}` : '/transacoes?sem_categoria=1';
}

/** "Para onde foi o dinheiro": rosca + legenda. Tocar numa categoria abre as transações dela. */
export function CartaoGastosPorCategoria({
  resumo,
  mapa,
}: {
  resumo: Resumo;
  mapa: MapaCategorias;
}) {
  const despesas = resumo.despesas_mes;
  const grupos = agruparMenores<GastoCategoria>(resumo.gastos_por_categoria, 6, (total) => ({
    categoria: null,
    nome: 'Outros',
    icone: '',
    cor: COR_SEM_CATEGORIA,
    total_centavos: total,
    percentual: null,
    agrupado: true,
  }));
  const cor = (g: GastoCategoria) =>
    g.agrupado || !g.categoria ? COR_SEM_CATEGORIA : mapa.cor(g.categoria);
  const fatias: FatiaRosca[] = grupos.map((g, i) => ({
    chave: g.categoria ?? `sem-${i}`,
    valor: g.total_centavos,
    cor: cor(g),
    rotulo: `${g.nome} ${percentualInteiro(g.total_centavos, despesas)}%`,
  }));

  return (
    <Cartao titulo="Para onde foi o dinheiro">
      {grupos.length === 0 ? (
        <p className="text-sm text-secundario">Nenhum gasto neste mês ainda.</p>
      ) : (
        <div className="flex items-center gap-[18px]">
          <Rosca
            fatias={fatias}
            rotulo="Gastos por categoria"
            centro={brlCompacto(despesas)}
            legendaCentro="gasto"
          />
          <ul className="flex min-w-0 flex-1 flex-col text-xs">
            {grupos.map((g, i) => (
              <li key={g.categoria ?? `sem-${i}`}>
                <Link
                  to={linkCategoria(g)}
                  className="flex min-h-8 items-center gap-2"
                  aria-label={`${g.nome}: ${brl(g.total_centavos)}, ${percentualInteiro(g.total_centavos, despesas)}%. Ver transações`}
                >
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: cor(g) }}
                  />
                  <span className="flex-1 truncate">{g.nome}</span>
                  <span className="num">{percentualInteiro(g.total_centavos, despesas)}%</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Cartao>
  );
}

const MESES_CURTOS = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
];

export function CartaoProximasContas({ contas }: { contas: Esquemas['ProximaConta'][] }) {
  const hoje = hojeISO();
  return (
    <Cartao
      titulo="Próximas contas"
      acao={{ rotulo: 'Ver mês', para: '/contas' }}
      className="gap-1"
    >
      {contas.length === 0 ? (
        <p className="pt-2 text-sm text-secundario">Nada vencendo nos próximos 7 dias.</p>
      ) : (
        <ul className="divide-y divide-divisoria pt-1.5">
          {contas.map((c) => {
            const urgente = diasEntre(hoje, c.vencimento) <= 1;
            const data = lerData(c.vencimento);
            return (
              <li key={c.ocorrencia} className="flex min-h-[52px] items-center gap-3">
                <span
                  aria-hidden
                  className={cx(
                    'flex size-10 flex-col items-center justify-center rounded-xl text-[10px] leading-tight',
                    urgente ? 'bg-despesa/15 text-despesa' : 'bg-elevado text-secundario',
                  )}
                >
                  <span className={cx('num text-[15px] font-bold', !urgente && 'text-texto')}>
                    {String(data.getDate()).padStart(2, '0')}
                  </span>
                  {MESES_CURTOS[data.getMonth()]}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{c.nome}</span>
                  <span className={cx('text-[11px]', urgente ? 'text-despesa' : 'text-secundario')}>
                    {prazoVencimento(c.vencimento, hoje)}
                    <span className="sr-only">, {diaMes(c.vencimento)}</span>
                  </span>
                </span>
                <span className="num text-sm font-semibold">{brl(c.valor_centavos)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Cartao>
  );
}

export function CartaoOrcamentos({
  orcamentos,
  mapa,
}: {
  orcamentos: Esquemas['OrcamentoResumo'][];
  mapa: MapaCategorias;
}) {
  if (orcamentos.length === 0) return null;
  return (
    <Cartao titulo="Orçamentos">
      {orcamentos.map((o) => {
        const percentual = o.percentual;
        const cor = corDoOrcamento(percentual, mapa.cor(o.categoria));
        const estourado = percentual >= 85;
        return (
          <Link
            key={o.orcamento}
            to={`/transacoes?categoria=${o.categoria}`}
            className="flex flex-col gap-1.5"
          >
            <span className="flex justify-between gap-2 text-[13px]">
              <span className="truncate">{o.nome}</span>
              <span className="shrink-0 num" style={estourado ? { color: cor } : undefined}>
                <span className={estourado ? undefined : 'text-secundario'}>
                  {brlCompacto(o.gasto_centavos)} de{' '}
                  {formatarCentavos(o.limite_centavos, { compacto: true, semMoeda: true })}
                </span>
              </span>
            </span>
            <BarraProgresso percentual={percentual} cor={cor} rotulo={`Orçamento de ${o.nome}`} />
          </Link>
        );
      })}
    </Cartao>
  );
}

export function CartaoEvolucao({ meses, mes }: { meses: EvolucaoMes[]; mes: Mes }) {
  const barras = meses.map((m) => {
    const chave = mesDaData(m.mes);
    return {
      chave,
      rotulo: rotuloMesCurto(chave),
      receitas: m.receitas,
      despesas: m.despesas,
      atual: chave === mes,
      descricao: `${rotuloMesCurto(chave)}: receitas ${brl(m.receitas)}, despesas ${brl(m.despesas)}`,
    };
  });
  return (
    <Cartao titulo="Últimos 6 meses">
      <div aria-hidden className="-mt-2 flex gap-2.5 text-[11px] text-secundario">
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-sm bg-destaque" />
          Receitas
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-sm bg-despesa" />
          Despesas
        </span>
      </div>
      <BarrasMensais meses={barras} />
    </Cartao>
  );
}

export function CartaoMaioresGastos({
  gastos,
  mapa,
}: {
  gastos: Esquemas['MaiorGasto'][];
  mapa: MapaCategorias;
}) {
  if (gastos.length === 0) return null;
  return (
    <Cartao
      titulo="Maiores gastos do mês"
      acao={{ rotulo: 'Ver todos', para: '/transacoes' }}
      className="gap-1"
    >
      <ul className="divide-y divide-divisoria pt-1.5">
        {gastos.map((g) => (
          <li key={g.transacao}>
            <Link
              to={`/transacoes?editar=${g.transacao}`}
              className="flex min-h-11 items-center justify-between gap-3 py-1 text-sm"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{g.descricao}</span>
                <span className="text-[11px] text-secundario">
                  {[
                    g.categoria_nome ?? mapa.buscar(g.categoria)?.nome ?? 'Sem categoria',
                    diaMes(g.data),
                  ].join(' · ')}
                </span>
              </span>
              <span className="shrink-0 num">{brl(g.valor_centavos)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}
