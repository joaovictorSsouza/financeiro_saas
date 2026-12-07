import { useState } from 'react';

import type { Conta, Ocorrencia, Recorrencia } from '@/api/consultas';
import { mensagemAmigavel } from '@/api/erros';
import { useApagarTransacao, useCriarTransacao, useDesmarcar, useMarcarPaga } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import { contaPadrao, contasAtivas, gravarUltimaConta } from '@/lib/contas';
import { diaMes, hojeISO } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { Botao } from '@/ui/Botao';
import {
  EntradaLinha,
  EntradaValorLinha,
  GrupoCampos,
  Interruptor,
  Linha,
  SelecaoLinha,
} from '@/ui/Formulario';

import { AVISO_SO_MARCAR } from './mensagens';

type MarcarProps = {
  ocorrencia: Ocorrencia;
  recorrencia: Recorrencia | undefined;
  contas: Conta[];
  aoConcluir: () => void;
  /** Sempre lança o pagamento (painel do Início: pagar não muda o disponível). */
  sempreLancar?: boolean;
};

/**
 * Marcar como paga (ou recebida). Como os lançamentos são manuais, por padrão o app também
 * lança o pagamento como transação (atualizando o saldo da conta) e vincula à ocorrência.
 * Se o pagamento já foi lançado, dá para só marcar.
 */
export function MarcarPaga({
  ocorrencia,
  recorrencia,
  contas,
  aoConcluir,
  sempreLancar = false,
}: MarcarProps) {
  // O lançamento é um passo antes de marcar: a espera pelos dados novos fica para o fim.
  const criar = useCriarTransacao({ erroTratado: true, esperar: false });
  const marcar = useMarcarPaga(ERRO_NO_FORMULARIO);
  const avisar = useAvisar();
  const receita = ocorrencia.tipo === 'receita';
  const [lancar, setLancar] = useState(true);
  const [valor, setValor] = useState<number | null>(ocorrencia.valor_centavos);
  const [data, setData] = useState(hojeISO);
  const [conta, setConta] = useState(() => contaPadrao(contas, recorrencia?.conta_padrao) ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const pendente = criar.isPending || marcar.isPending;

  const confirmar = async () => {
    setErro(null);
    if (lancar && (valor === null || valor <= 0)) return setErro('Informe o valor pago.');
    if (lancar && !conta) return setErro('Escolha a conta.');
    try {
      let transacao: string | null = null;
      if (lancar && valor !== null) {
        const criada = await criar.mutateAsync({
          tipo: receita ? 'entrada' : 'saida',
          valor_centavos: valor,
          categoria: ocorrencia.categoria,
          conta,
          data,
          descricao: ocorrencia.nome,
        });
        transacao = criada.id;
        gravarUltimaConta(conta);
      }
      try {
        await marcar.mutateAsync({ id: ocorrencia.id, paga_em: data, transacao });
      } catch (e) {
        if (transacao) {
          setErro(
            `O lançamento foi salvo, mas não deu para marcar a conta: ${mensagemAmigavel(e)}`,
          );
          return;
        }
        throw e;
      }
      aoConcluir();
      avisar({ mensagem: `${ocorrencia.nome} ${receita ? 'recebida' : 'paga'}.` });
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
      <div className="flex flex-col items-center gap-1 py-1 text-center">
        <span className="text-sm text-secundario">
          {ocorrencia.nome} · vence {diaMes(ocorrencia.vencimento)}
        </span>
        <span className="num text-[28px] font-semibold">
          {formatarCentavos(ocorrencia.valor_centavos)}
        </span>
      </div>
      {!sempreLancar && (
        <GrupoCampos>
          <Interruptor
            ligado={lancar}
            aoMudar={setLancar}
            rotulo={receita ? 'Lançar o recebimento' : 'Lançar o pagamento'}
            descricao="Cria a transação e atualiza o saldo da conta. Desligue se já lançou."
          />
        </GrupoCampos>
      )}
      {!lancar && !receita && (
        <p role="note" className="rounded-campo bg-alerta/10 px-4 py-3 text-sm text-alerta">
          {AVISO_SO_MARCAR}
        </p>
      )}
      <GrupoCampos>
        {lancar && (
          <Linha rotulo={receita ? 'Valor recebido' : 'Valor pago'}>
            {(id) => <EntradaValorLinha id={id} valor={valor} aoMudar={setValor} />}
          </Linha>
        )}
        <Linha rotulo={receita ? 'Recebido em' : 'Pago em'}>
          {(id) => (
            <EntradaLinha
              id={id}
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          )}
        </Linha>
        {lancar && (
          <Linha rotulo={receita ? 'Na conta' : 'Pago com'}>
            {(id) => (
              <SelecaoLinha id={id} value={conta} onChange={(e) => setConta(e.target.value)}>
                {contasAtivas(contas).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </SelecaoLinha>
            )}
          </Linha>
        )}
      </GrupoCampos>
      {erro && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erro}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={pendente}>
        {receita ? 'Marcar como recebida' : 'Marcar como paga'}
      </Botao>
    </form>
  );
}

type DesmarcarProps = { ocorrencia: Ocorrencia; aoConcluir: () => void };

/** Voltar para "a pagar". Se havia lançamento vinculado, oferece apagá-lo junto. */
export function Desmarcar({ ocorrencia, aoConcluir }: DesmarcarProps) {
  const desmarcar = useDesmarcar(ERRO_NO_FORMULARIO);
  const apagar = useApagarTransacao(ERRO_NO_FORMULARIO);
  const avisar = useAvisar();
  const [erro, setErro] = useState<string | null>(null);
  const receita = ocorrencia.tipo === 'receita';

  const executar = async (apagarLancamento: boolean) => {
    setErro(null);
    try {
      // Primeiro desmarca (desliga o casamento automático), depois apaga o lançamento.
      await desmarcar.mutateAsync(ocorrencia.id);
      if (apagarLancamento && ocorrencia.transacao) await apagar.mutateAsync(ocorrencia.transacao);
      aoConcluir();
      avisar({ mensagem: `${ocorrencia.nome} voltou para ${receita ? 'a receber' : 'a pagar'}.` });
    } catch (e) {
      setErro(mensagemAmigavel(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-secundario">
        {ocorrencia.nome} ({formatarCentavos(ocorrencia.valor_centavos)}) foi marcada como{' '}
        {receita ? 'recebida' : 'paga'}
        {ocorrencia.paga_em ? ` em ${diaMes(ocorrencia.paga_em)}` : ''}.
        {ocorrencia.transacao
          ? ' Ela está vinculada a um lançamento. Ao desmarcar, o app não vincula de novo sozinho.'
          : ''}
      </p>
      {erro && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erro}
        </p>
      )}
      <Botao
        variante="secundario"
        larguraTotal
        carregando={desmarcar.isPending && !apagar.isPending}
        onClick={() => void executar(false)}
      >
        {ocorrencia.transacao ? 'Desmarcar e manter o lançamento' : 'Desmarcar'}
      </Botao>
      {ocorrencia.transacao && (
        <Botao
          variante="perigo"
          larguraTotal
          carregando={apagar.isPending}
          onClick={() => void executar(true)}
        >
          Desmarcar e apagar o lançamento
        </Botao>
      )}
    </div>
  );
}
