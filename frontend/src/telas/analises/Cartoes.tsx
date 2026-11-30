import { Link } from 'react-router';

import type { Analises } from '@/api/consultas';
import {
  larguraRelativa,
  partesDaFrase,
  textoVariacao,
  tomVariacao,
  type Assinatura,
  type CategoriaAnalise,
} from '@/lib/analises';
import { COR_SEM_CATEGORIA, type MapaCategorias } from '@/lib/categorias';
import { diaMes } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { Botao } from '@/ui/Botao';
import { Cartao } from '@/ui/Cartao';
import { cx } from '@/ui/classes';

const brl = (c: number) => formatarCentavos(c);
const brlCompacto = (c: number) => formatarCentavos(c, { compacto: true });

const TONS = { destaque: 'text-destaque', despesa: 'text-despesa', neutro: 'text-secundario' };

/** "Novembro × outubro" e a frase gerada no backend, com o valor realçado. */
export function CartaoResumo({ analises }: { analises: Analises }) {
  const { texto, destaque, sentido } = analises.resumo;
  const [antes, realce, depois] = partesDaFrase(texto, destaque);
  return (
    <section aria-label="Resumo" className="flex flex-col gap-1 rounded-cartao bg-cartao p-4">
      <span className="text-xs text-secundario">{analises.rotulos.titulo}</span>
      <p className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
        {antes}
        {realce && (
          <span
            className={cx(
              'num',
              sentido === 'menos' && 'text-destaque',
              sentido === 'mais' && 'text-despesa',
            )}
          >
            {realce}
          </span>
        )}
        {depois}
      </p>
    </section>
  );
}

/** Gasto por categoria no período, com a variação sobre o anterior. Toque abre a evolução. */
export function CartaoCategorias({
  analises,
  mapa,
  aoAbrir,
}: {
  analises: Analises;
  mapa: MapaCategorias;
  aoAbrir: (categoria: CategoriaAnalise) => void;
}) {
  const categorias = analises.categorias.filter((c) => c.total_centavos > 0);
  const maior = Math.max(0, ...categorias.map((c) => c.total_centavos));
  const cor = (c: CategoriaAnalise) => (c.categoria ? mapa.cor(c.categoria) : COR_SEM_CATEGORIA);
  return (
    <section className="flex flex-col gap-3 rounded-cartao bg-cartao p-4">
      <div className="flex justify-between gap-3 text-xs text-secundario">
        <span>Categoria</span>
        <span className="shrink-0">
          {analises.rotulos.atual} · vs {analises.rotulos.anterior}
        </span>
      </div>
      {categorias.length === 0 ? (
        <p className="text-sm text-secundario">Nenhum gasto neste período.</p>
      ) : (
        <ul aria-label="Gastos por categoria" className="flex flex-col gap-1">
          {categorias.map((c, i) => (
            <li key={c.categoria ?? `sem-${String(i)}`}>
              <button
                type="button"
                onClick={() => aoAbrir(c)}
                aria-label={`${c.nome}: ${brl(c.total_centavos)}, ${textoVariacao(c.percentual)} sobre o período anterior. Ver evolução`}
                className="flex min-h-11 w-full flex-col justify-center gap-1.5 py-1 text-left"
              >
                <span className="flex w-full justify-between gap-2 text-[13px]">
                  <span className="min-w-0 truncate">{c.nome}</span>
                  <span className="shrink-0 num">
                    {brlCompacto(c.total_centavos)}{' '}
                    <span className={TONS[tomVariacao(c.percentual)]}>
                      {textoVariacao(c.percentual)}
                    </span>
                  </span>
                </span>
                <span aria-hidden className="h-1.5 w-full rounded-full bg-divisoria">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${String(larguraRelativa(c.total_centavos, maior))}%`,
                      backgroundColor: cor(c),
                    }}
                  />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CartaoOndeMaisGasto({ analises }: { analises: Analises }) {
  if (analises.onde_mais_gasto.length === 0) return null;
  return (
    <Cartao titulo="Onde mais gasto" className="gap-1">
      <ul className="divide-y divide-divisoria pt-1.5">
        {analises.onde_mais_gasto.map((g) => (
          <li key={g.chave} className="flex min-h-11 items-center justify-between gap-3 py-1">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm">{g.descricao}</span>
              <span className="text-[11px] text-secundario">
                {g.vezes === 1 ? '1 vez' : `${String(g.vezes)} vezes`}
              </span>
            </span>
            <span className="shrink-0 num text-sm">{brl(g.total_centavos)}</span>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}

export function CartaoMaioresGastos({
  analises,
  mapa,
}: {
  analises: Analises;
  mapa: MapaCategorias;
}) {
  if (analises.maiores_gastos.length === 0) return null;
  return (
    <Cartao titulo="Maiores gastos" className="gap-1">
      <ul className="divide-y divide-divisoria pt-1.5">
        {analises.maiores_gastos.map((g) => (
          <li key={g.transacao}>
            <Link
              to={`/transacoes?editar=${g.transacao}`}
              className="flex min-h-11 items-center justify-between gap-3 py-1 text-sm"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{g.descricao}</span>
                <span className="truncate text-[11px] text-secundario">
                  {[mapa.buscar(g.categoria)?.nome ?? 'Sem categoria', diaMes(g.data)].join(' · ')}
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

/** Gastos que se repetem (3 dos últimos 4 meses, valor ±10%), com o atalho para conta fixa. */
export function CartaoAssinaturas({
  analises,
  aoTransformar,
}: {
  analises: Analises;
  aoTransformar: (assinatura: Assinatura) => void;
}) {
  if (analises.assinaturas.length === 0) return null;
  return (
    <section
      aria-label="Assinaturas detectadas"
      className="flex flex-col gap-1 rounded-cartao bg-cartao p-4"
    >
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Assinaturas detectadas</h2>
        <span className="shrink-0 num text-[13px] text-secundario">
          {brl(analises.assinaturas_total_centavos)}/mês
        </span>
      </div>
      <ul className="divide-y divide-divisoria">
        {analises.assinaturas.map((a) => (
          <li key={a.chave} className="flex flex-col gap-1 py-2.5">
            <span className="flex min-h-7 items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{a.nome}</span>
              <span className="shrink-0 num">{brl(a.valor_mensal_centavos)}</span>
            </span>
            <span className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-secundario">
                em {a.meses} dos últimos 4 meses · dia {a.dia_do_mes}
              </span>
              <Botao
                variante="fantasma"
                tamanho="normal"
                className="-mr-4 shrink-0 text-[13px]"
                onClick={() => aoTransformar(a)}
              >
                Transformar em conta fixa
              </Botao>
            </span>
          </li>
        ))}
      </ul>
      <p className="pt-1 text-[11px] text-secundario">
        Mesma descrição e valor parecido em pelo menos 3 dos últimos 4 meses.
      </p>
    </section>
  );
}
