import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { consultas, type Conta } from '@/api/consultas';
import { mensagemAmigavel } from '@/api/erros';
import { useAjustarSaldo } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import { ehCartao, faturaDoCartao, saldoDoCartao } from '@/lib/contas';
import { formatarCentavos } from '@/lib/dinheiro';
import { mesAtual } from '@/lib/mes';
import { previaDoAjuste } from '@/lib/posicao';
import { Botao } from '@/ui/Botao';
import { cx } from '@/ui/classes';
import { EntradaValorLinha, GrupoCampos, Linha } from '@/ui/Formulario';

type Props = { conta: Conta; aoConcluir: () => void };

/**
 * "Ajustar saldo": o usuário informa o saldo real de hoje, como está no banco (no cartão, a
 * fatura em aberto). Mostra o antes e o depois (a conta, o saldo atual e o disponível) e só
 * grava no "Confirmar ajuste". O backend ancora o saldo no início de hoje: lançamentos com
 * data anterior deixam de mudar o saldo atual, e nada é apagado.
 */
export function AjustarSaldo({ conta, aoConcluir }: Props) {
  const ajustar = useAjustarSaldo(ERRO_NO_FORMULARIO);
  const avisar = useAvisar();
  // A prévia usa a posição do mês atual (pré-carregada pelo Início).
  const { data: resumo } = useQuery(consultas.resumo(mesAtual()));
  const cartao = ehCartao(conta);
  const atual = conta.saldo_centavos ?? 0;
  const [valor, setValor] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const novoSaldo = valor === null ? null : cartao ? saldoDoCartao(valor) : valor;
  const previa =
    novoSaldo === null ? null : previaDoAjuste(conta, novoSaldo, resumo?.posicao ?? undefined);
  const igual = novoSaldo === atual;
  const exibir = (saldo: number) => formatarCentavos(cartao ? faturaDoCartao(saldo) : saldo);

  const confirmar = async () => {
    setErro(null);
    if (novoSaldo === null) return setErro('Informe o saldo do banco.');
    if (cartao && valor !== null && valor < 0) return setErro('A fatura não pode ser negativa.');
    try {
      await ajustar.mutateAsync({ id: conta.id, saldo_centavos: novoSaldo });
      aoConcluir();
      avisar({ mensagem: `Saldo de ${conta.nome} ajustado.` });
    } catch (e) {
      setErro(mensagemAmigavel(e));
    }
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void confirmar();
      }}
      className="flex flex-col gap-4"
    >
      <p className="px-1 text-sm text-secundario">
        {cartao
          ? `Informe a fatura em aberto de ${conta.nome}, como está no app do banco.`
          : `Informe o saldo de ${conta.nome} agora, como está no app do banco.`}
      </p>
      <GrupoCampos>
        <Linha rotulo={cartao ? 'Fatura no app do banco' : 'Saldo no app do banco'}>
          {(id) => (
            <EntradaValorLinha
              id={id}
              valor={valor}
              aoMudar={setValor}
              permitirNegativo={!cartao}
              autoFocus
            />
          )}
        </Linha>
      </GrupoCampos>

      <dl aria-label="Antes e depois" className="flex flex-col gap-2 rounded-item bg-elevado p-4">
        <LinhaPrevia
          rotulo={cartao ? `Fatura de ${conta.nome}` : `Saldo de ${conta.nome}`}
          antes={exibir(atual)}
          depois={previa ? exibir(previa.contaDepois) : null}
        />
        {!cartao && previa?.saldoAtualAntes !== null && resumo && (
          <>
            <LinhaPrevia
              rotulo="Na conta hoje (todas)"
              antes={formatarCentavos(resumo.posicao.saldo_atual)}
              depois={
                previa?.saldoAtualDepois != null ? formatarCentavos(previa.saldoAtualDepois) : null
              }
            />
            {resumo.posicao.disponivel !== null && (
              <LinhaPrevia
                rotulo="Disponível"
                antes={formatarCentavos(resumo.posicao.disponivel)}
                depois={
                  previa?.disponivelDepois != null
                    ? formatarCentavos(previa.disponivelDepois)
                    : null
                }
                negativo={(previa?.disponivelDepois ?? resumo.posicao.disponivel) < 0}
              />
            )}
          </>
        )}
      </dl>

      <p className="px-1 text-xs text-secundario">
        Nenhum lançamento é apagado. Lançamentos com data anterior a hoje passam a não mudar o saldo
        atual; os de hoje em diante continuam mudando.
      </p>
      {erro && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erro}
        </p>
      )}
      <Botao
        type="submit"
        larguraTotal
        carregando={ajustar.isPending}
        disabled={novoSaldo === null || igual}
      >
        Confirmar ajuste
      </Botao>
    </form>
  );
}

function LinhaPrevia({
  rotulo,
  antes,
  depois,
  negativo,
}: {
  rotulo: string;
  antes: string;
  depois: string | null;
  negativo?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="min-w-0 truncate text-secundario">{rotulo}</dt>
      <dd className="flex shrink-0 items-baseline gap-1.5 num">
        <span className={cx(depois !== null && 'text-secundario line-through')}>{antes}</span>
        {depois !== null && (
          <>
            <span aria-hidden>→</span>
            <span className="sr-only">depois:</span>
            <span className={cx('font-semibold', negativo && 'text-despesa')}>{depois}</span>
          </>
        )}
      </dd>
    </div>
  );
}
