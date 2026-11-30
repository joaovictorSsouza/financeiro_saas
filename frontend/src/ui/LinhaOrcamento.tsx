import type { OrcamentoDoMes } from '@/api/consultas';
import { corDoOrcamento, faixaDoOrcamento } from '@/lib/dashboard';
import { formatarCentavos } from '@/lib/dinheiro';

import { BarraProgresso } from './BarraProgresso';

const brlCompacto = (c: number) => formatarCentavos(c, { compacto: true });

/**
 * Gasto × limite de um orçamento: a barra mostra o realizado cheio e o previsto (agendadas e
 * contas fixas não pagas) na mesma cor, mais clara. A faixa (cor) usa o realizado: a partir
 * de 80% alerta, de 100% estourado. "pode estourar" quando realizado + previsto passa do
 * limite.
 */
export function LinhaOrcamento({
  orcamento: o,
  corCategoria,
}: {
  orcamento: OrcamentoDoMes;
  corCategoria: string;
}) {
  const faixa = faixaDoOrcamento(o.percentual);
  const cor = corDoOrcamento(o.percentual, corCategoria);
  const destacado = faixa !== 'normal';
  const podeEstourar = o.pode_estourar && faixa !== 'estourado';
  return (
    <span className="flex flex-col gap-1.5">
      <span className="flex justify-between gap-2 text-[13px]">
        <span className="min-w-0 truncate">{o.nome}</span>
        <span className="shrink-0 num" style={destacado ? { color: cor } : undefined}>
          <span className={destacado ? undefined : 'text-secundario'}>
            {brlCompacto(o.gasto_centavos)} de{' '}
            {formatarCentavos(o.limite_centavos, { compacto: true, semMoeda: true })}
          </span>
        </span>
      </span>
      <BarraProgresso
        percentual={o.percentual}
        previsto={o.percentual_com_previsto - o.percentual}
        cor={cor}
        rotulo={`Orçamento de ${o.nome}`}
      />
      {(o.previsto_centavos > 0 || faixa === 'estourado') && (
        <span className="flex justify-between gap-2 text-[11px] text-secundario">
          <span className="min-w-0 truncate">
            {o.previsto_centavos > 0 && (
              <>
                + <span className="num">{brlCompacto(o.previsto_centavos)}</span> previsto
              </>
            )}
          </span>
          {podeEstourar && <span className="shrink-0 text-alerta">pode estourar</span>}
          {faixa === 'estourado' && <span className="shrink-0 text-despesa">estourou</span>}
        </span>
      )}
    </span>
  );
}
