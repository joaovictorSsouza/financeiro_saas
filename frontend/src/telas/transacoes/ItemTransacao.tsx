import { ArrowLeftRight } from 'lucide-react';

import type { Conta, Transacao } from '@/api/consultas';
import type { MapaCategorias } from '@/lib/categorias';
import { formatarCentavos } from '@/lib/dinheiro';
import { Avatar } from '@/ui/Avatar';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { cx } from '@/ui/classes';

type Props = {
  transacao: Transacao;
  mapa: MapaCategorias;
  contas: Map<string, Conta>;
  aoAbrir: () => void;
  aoEscolherCategoria: () => void;
};

/** Linha da lista de transações, como em docs/design/telas/Transacoes.dc.html. */
export function ItemTransacao({ transacao: t, mapa, contas, aoAbrir, aoEscolherCategoria }: Props) {
  const categoria = mapa.buscar(t.categoria);
  const conta = contas.get(t.conta)?.nome;
  const entrada = t.tipo === 'entrada';
  const transferencia = Boolean(t.transferencia);
  const valor = formatarCentavos(entrada ? t.valor_centavos : -t.valor_centavos, {
    sinal: entrada ? 'sempre' : 'auto',
  });

  return (
    <li className={cx('relative flex min-h-[60px] items-center gap-3', t.ignorada && 'opacity-55')}>
      {/* A linha inteira abre a edição; o "Escolher categoria" fica por cima. */}
      <button
        type="button"
        onClick={aoAbrir}
        aria-label={`${t.descricao}, ${valor}${t.agendada ? ', agendada' : ''}. Editar`}
        className="absolute inset-0 rounded-xl"
      />
      <span aria-hidden className="pointer-events-none">
        {t.ignorada ? (
          <Avatar cor="#9AA3AB">
            <ArrowLeftRight className="size-[18px]" />
          </Avatar>
        ) : (
          <AvatarCategoria categoria={categoria} cor={mapa.cor(t.categoria)} />
        )}
      </span>
      <span className="pointer-events-none flex min-w-0 flex-1 flex-col gap-0.5">
        <span aria-hidden className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm">{t.descricao}</span>
          {t.agendada && (
            <span className="shrink-0 rounded-full bg-alerta/15 px-1.5 py-px text-[10px] font-semibold text-alerta">
              agendada
            </span>
          )}
        </span>
        {categoria || t.ignorada ? (
          <span aria-hidden className="truncate text-[11px] text-secundario">
            {[
              categoria?.nome,
              conta,
              transferencia ? 'transferência' : t.ignorada ? 'ignorada' : null,
              t.estorno ? 'estorno' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        ) : (
          <button
            type="button"
            onClick={aoEscolherCategoria}
            className="pointer-events-auto relative z-10 self-start text-[11px] font-semibold text-despesa before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
          >
            Escolher categoria
          </button>
        )}
      </span>
      <span
        aria-hidden
        className={cx(
          'pointer-events-none shrink-0 num text-sm',
          entrada && !t.ignorada && 'text-destaque',
        )}
      >
        {valor}
      </span>
    </li>
  );
}
