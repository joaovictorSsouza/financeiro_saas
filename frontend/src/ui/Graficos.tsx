import { alturasDasBarras, fatiasDaRosca, partesDaFatia } from '@/lib/graficos';

export type FatiaRosca = {
  chave: string;
  /** Total da fatia (realizado + previsto). */
  valor: number;
  /** Parte prevista do total: desenhada na mesma cor, mais clara. */
  previsto?: number;
  cor: string;
  rotulo: string;
};

/** Opacidade da parte prevista (a mesma das barras de orçamento, `opacity-40`). */
const OPACIDADE_PREVISTO = 0.4;

const TAMANHO = 132;
const RAIO = 54;
const ESPESSURA = 16;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;

/** Rosca de gastos por categoria (SVG próprio, como em docs/design/telas/Main.dc.html). */
export function Rosca({
  fatias,
  rotulo,
  centro,
  legendaCentro,
}: {
  fatias: readonly FatiaRosca[];
  rotulo: string;
  centro: string;
  legendaCentro: string;
}) {
  const desenho = fatiasDaRosca(
    fatias.map((f) => ({ item: f, valor: f.valor })),
    CIRCUNFERENCIA,
    1.5,
  );
  return (
    <div className="relative size-[132px] shrink-0">
      <svg
        width={TAMANHO}
        height={TAMANHO}
        viewBox={`0 0 ${TAMANHO} ${TAMANHO}`}
        role="img"
        aria-label={`${rotulo}: ${fatias.map((f) => f.rotulo).join(', ')}`}
      >
        <g
          transform={`rotate(-90 ${TAMANHO / 2} ${TAMANHO / 2})`}
          fill="none"
          strokeWidth={ESPESSURA}
        >
          <circle cx={TAMANHO / 2} cy={TAMANHO / 2} r={RAIO} stroke="#242A30" />
          {desenho.map((fatia) => {
            const { cheio, claro } = partesDaFatia(
              fatia.comprimento,
              fatia.valor,
              fatia.item.previsto ?? 0,
            );
            return (
              <g key={fatia.item.chave}>
                {cheio > 0 && (
                  <circle
                    cx={TAMANHO / 2}
                    cy={TAMANHO / 2}
                    r={RAIO}
                    stroke={fatia.item.cor}
                    strokeDasharray={`${String(cheio)} ${String(CIRCUNFERENCIA)}`}
                    strokeDashoffset={-fatia.inicio}
                  />
                )}
                {claro > 0 && (
                  <circle
                    data-previsto
                    cx={TAMANHO / 2}
                    cy={TAMANHO / 2}
                    r={RAIO}
                    stroke={fatia.item.cor}
                    strokeOpacity={OPACIDADE_PREVISTO}
                    strokeDasharray={`${String(claro)} ${String(CIRCUNFERENCIA)}`}
                    strokeDashoffset={-(fatia.inicio + cheio)}
                  />
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] text-secundario">{legendaCentro}</span>
        <span className="num text-[17px] font-semibold">{centro}</span>
      </div>
    </div>
  );
}

export type BarraMes = {
  chave: string;
  rotulo: string;
  receitas: number;
  despesas: number;
  atual: boolean;
  descricao: string;
};

const ALTURA_BARRAS = 104;

/** Receitas × despesas por mês, em barras lado a lado (SVG próprio). */
export function BarrasMensais({ meses }: { meses: readonly BarraMes[] }) {
  // Mesma escala para receitas e despesas: [r0, d0, r1, d1, ...].
  const alturas = alturasDasBarras(
    meses.flatMap((m) => [m.receitas, m.despesas]),
    ALTURA_BARRAS,
  );
  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="list"
        aria-label="Receitas e despesas dos últimos meses"
        className="grid h-[120px] grid-cols-6 items-end gap-2"
      >
        {meses.map((m, i) => (
          <div
            key={m.chave}
            role="listitem"
            aria-label={m.descricao}
            className="flex items-end justify-center gap-[3px]"
          >
            <div className="w-3 rounded bg-destaque" style={{ height: alturas[2 * i] ?? 0 }} />
            <div className="w-3 rounded bg-despesa" style={{ height: alturas[2 * i + 1] ?? 0 }} />
          </div>
        ))}
      </div>
      <div aria-hidden className="grid grid-cols-6 gap-2 text-center text-[11px] text-secundario">
        {meses.map((m) => (
          <span key={m.chave} className={m.atual ? 'font-semibold text-texto' : undefined}>
            {m.rotulo}
          </span>
        ))}
      </div>
    </div>
  );
}

export type PontoCategoria = {
  chave: string;
  rotulo: string;
  valor: number;
  /** Mês dentro do período escolhido: cor cheia (os outros ficam mais claros). */
  noPeriodo: boolean;
  descricao: string;
};

const ALTURA_EVOLUCAO = 120;

/** Evolução mensal de uma categoria (12 barras na cor dela; SVG próprio, sem biblioteca). */
export function BarrasCategoria({
  pontos,
  cor,
  rotulo,
}: {
  pontos: readonly PontoCategoria[];
  cor: string;
  rotulo: string;
}) {
  const alturas = alturasDasBarras(
    pontos.map((p) => Math.max(p.valor, 0)),
    ALTURA_EVOLUCAO,
  );
  const largura = 100 / Math.max(pontos.length, 1);
  return (
    <div className="flex flex-col gap-1.5">
      <svg
        role="img"
        aria-label={`${rotulo}: ${pontos.map((p) => p.descricao).join(', ')}`}
        viewBox={`0 0 100 ${String(ALTURA_EVOLUCAO)}`}
        preserveAspectRatio="none"
        className="h-[120px] w-full"
      >
        {pontos.map((p, i) => {
          const altura = alturas[i] ?? 0;
          return (
            <rect
              key={p.chave}
              x={i * largura + largura * 0.18}
              y={ALTURA_EVOLUCAO - altura}
              width={largura * 0.64}
              height={altura}
              rx={1.2}
              fill={cor}
              fillOpacity={p.noPeriodo ? 1 : 0.35}
            />
          );
        })}
      </svg>
      <div
        aria-hidden
        className="grid text-center text-[10px] text-secundario"
        style={{ gridTemplateColumns: `repeat(${String(pontos.length)}, minmax(0, 1fr))` }}
      >
        {pontos.map((p) => (
          <span key={p.chave} className={p.noPeriodo ? 'text-texto' : undefined}>
            {p.rotulo}
          </span>
        ))}
      </div>
    </div>
  );
}
