import type { Conta } from '@/api/consultas';
import { ROTULO_TIPO_CONTA, ehCartao, faturaDoCartao, limiteDisponivel } from '@/lib/contas';
import { formatarCentavos } from '@/lib/dinheiro';
import { ICONE_TIPO_CONTA } from '@/ui/iconesConta';
import { ItemLista } from '@/ui/Lista';

/** Linha de uma conta manual: tipo, nome e saldo (no cartão, a fatura e o disponível). */
export function ItemConta({ conta, aoTocar }: { conta: Conta; aoTocar?: () => void }) {
  const tipo = conta.tipo ?? 'outro';
  const Icone = ICONE_TIPO_CONTA[tipo];
  const saldo = conta.saldo_centavos ?? 0;
  const cartao = ehCartao(conta);
  const disponivel = cartao ? limiteDisponivel(conta) : null;
  const detalhes = [conta.instituicao, ROTULO_TIPO_CONTA[tipo]].filter(Boolean).join(' · ');

  return (
    <ItemLista
      aoTocar={aoTocar}
      esmaecido={conta.ativa === false}
      inicio={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-elevado">
          <Icone aria-hidden className="size-5" strokeWidth={1.8} />
        </span>
      }
      titulo={conta.nome}
      subtitulo={
        cartao && disponivel !== null
          ? `${detalhes} · disponível ${formatarCentavos(disponivel, { compacto: true })}`
          : detalhes
      }
      fim={
        <span className="flex flex-col items-end">
          <span
            className={`num text-sm font-semibold ${!cartao && saldo < 0 ? 'text-despesa' : ''}`}
          >
            {formatarCentavos(cartao ? faturaDoCartao(saldo) : saldo)}
          </span>
          {cartao && <span className="text-[11px] text-secundario">fatura</span>}
        </span>
      }
    />
  );
}
