import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { consultas, type Conta } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useTransferir } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import { contaPadrao, ehCartao, faturaDoCartao, gravarUltimaConta } from '@/lib/contas';
import { dataCurta, hojeISO } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { Botao } from '@/ui/Botao';
import { Carregando } from '@/ui/Estados';
import { EntradaLinha, EntradaValorLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';

type Props = {
  cartao: Conta;
  contas: Conta[];
  aoConcluir: () => void;
};

/**
 * "Pagar fatura": escolhe a conta de origem, o valor (padrão: a fatura que vence) e a data.
 * Cria a saída na origem e a entrada no cartão, ligadas e ignoradas (não contam como
 * despesa). Com data futura, o pagamento fica agendado e entra na previsão do mês.
 */
export function PagarFatura({ cartao, contas, aoConcluir }: Props) {
  const fatura = useQuery(consultas.fatura(cartao.id));
  if (fatura.isPending) return <Carregando linhas={2} rotulo="Carregando a fatura" />;
  // Sem a fatura projetada (erro ou nada a vencer), o padrão é a fatura em aberto.
  const valorPadrao = fatura.data?.valor_centavos ?? faturaDoCartao(cartao.saldo_centavos ?? 0);
  return (
    <Formulario
      cartao={cartao}
      contas={contas}
      aoConcluir={aoConcluir}
      valorPadrao={valorPadrao > 0 ? valorPadrao : null}
      vencimento={fatura.data?.vencimento}
    />
  );
}

function Formulario({
  cartao,
  contas,
  aoConcluir,
  valorPadrao,
  vencimento,
}: Props & { valorPadrao: number | null; vencimento: string | undefined }) {
  const transferir = useTransferir(ERRO_NO_FORMULARIO);
  const avisar = useAvisar();
  const origens = contas.filter((c) => c.ativa !== false && !ehCartao(c));
  const [origem, setOrigem] = useState(() => {
    const padrao = contaPadrao(origens);
    return origens.some((c) => c.id === padrao) ? (padrao ?? '') : (origens[0]?.id ?? '');
  });
  const [valor, setValor] = useState<number | null>(valorPadrao);
  const [data, setData] = useState(hojeISO);
  const [erro, setErro] = useState<string | null>(null);
  const agendado = data > hojeISO();

  const confirmar = async () => {
    setErro(null);
    if (!origem) return setErro('Cadastre uma conta corrente para pagar a fatura.');
    if (valor === null || valor <= 0) return setErro('Informe o valor do pagamento.');
    try {
      await transferir.mutateAsync({
        origem,
        destino: cartao.id,
        valor_centavos: valor,
        data,
      });
      gravarUltimaConta(origem);
      aoConcluir();
      avisar({
        mensagem: agendado
          ? `Pagamento de ${formatarCentavos(valor)} agendado para ${dataCurta(data)}.`
          : `Pagamento de ${formatarCentavos(valor)} lançado.`,
      });
    } catch (e) {
      const campos = e instanceof ErroApi ? errosDeCampo(e.dados) : {};
      setErro(Object.values(campos)[0] ?? mensagemAmigavel(e));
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
      {vencimento && (
        <p className="px-1 text-sm text-secundario">
          Fatura do {cartao.nome} que vence em {dataCurta(vencimento)}
          {valorPadrao ? `: ${formatarCentavos(valorPadrao)}.` : ', sem valor a pagar.'}
        </p>
      )}
      <GrupoCampos>
        <Linha rotulo="Pagar com">
          {(id) => (
            <SelecaoLinha id={id} value={origem} onChange={(e) => setOrigem(e.target.value)}>
              {origens.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </SelecaoLinha>
          )}
        </Linha>
        <Linha rotulo="Valor">
          {(id) => <EntradaValorLinha id={id} valor={valor} aoMudar={setValor} />}
        </Linha>
        <Linha rotulo="Data">
          {(id) => (
            <EntradaLinha
              id={id}
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          )}
        </Linha>
      </GrupoCampos>
      <p className="px-1 text-xs text-secundario">
        {agendado
          ? 'Data futura: o pagamento fica agendado. Entra na previsão do mês e só sai do saldo nesse dia.'
          : 'Sai da conta escolhida e abate a fatura do cartão. Não conta como despesa (os gastos já foram lançados no cartão).'}
      </p>
      {erro && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erro}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={transferir.isPending}>
        {agendado ? 'Agendar pagamento' : 'Pagar fatura'}
      </Botao>
    </form>
  );
}
