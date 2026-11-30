import { useState } from 'react';

import type { Conta } from '@/api/consultas';
import { useCriarConta, useEditarConta } from '@/api/mutacoes';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import {
  NOME_PADRAO_CONTA,
  ROTULO_TIPO_CONTA,
  TIPOS_CONTA,
  faturaDoCartao,
  saldoDoCartao,
  type TipoConta,
} from '@/lib/contas';
import { Botao } from '@/ui/Botao';
import { EntradaLinha, EntradaValorLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';

type FormContaProps = {
  /** Sem conta: criação. */
  conta?: Conta | undefined;
  tipoInicial?: TipoConta;
  aoConcluir: (conta: Conta, acao: AcaoConta) => void;
};

export type AcaoConta = 'criada' | 'salva' | 'desativada' | 'reativada';

type Erros = Partial<Record<'nome' | 'saldo' | 'limite' | 'geral', string>>;

/**
 * Formulário de conta manual. No cartão, o usuário informa a fatura em aberto (positiva) e
 * o app grava o saldo negativo, que é como os gastos no cartão movem o saldo.
 */
export function FormConta({ conta, tipoInicial = 'corrente', aoConcluir }: FormContaProps) {
  const criar = useCriarConta();
  const editar = useEditarConta();
  const [tipo, setTipo] = useState<TipoConta>(conta?.tipo ?? tipoInicial);
  const [nome, setNome] = useState(conta?.nome ?? NOME_PADRAO_CONTA[tipoInicial]);
  const [nomeEditado, setNomeEditado] = useState(Boolean(conta));
  const [instituicao, setInstituicao] = useState(conta?.instituicao ?? '');
  // Conta nova: campo vazio (placeholder "0,00"), para o usuário só digitar.
  const [valor, setValor] = useState<number | null>(() => {
    if (!conta) return null;
    const saldo = conta.saldo_centavos ?? 0;
    return conta.tipo === 'cartao_credito' ? faturaDoCartao(saldo) : saldo;
  });
  const [limite, setLimite] = useState<number | null>(conta?.limite_centavos ?? null);
  const [erros, setErros] = useState<Erros>({});
  const cartao = tipo === 'cartao_credito';
  const salvando = criar.isPending || editar.isPending;

  const trocarTipo = (novo: TipoConta) => {
    setTipo(novo);
    if (!nomeEditado) setNome(NOME_PADRAO_CONTA[novo]);
  };

  const salvar = async () => {
    const novosErros: Erros = {};
    if (!nome.trim()) novosErros.nome = 'Dê um nome à conta.';
    if (cartao && valor !== null && valor < 0) novosErros.saldo = 'A fatura não pode ser negativa.';
    setErros(novosErros);
    if (Object.keys(novosErros).length > 0) return;

    const valorCentavos = valor ?? 0;
    const dados = {
      nome: nome.trim(),
      tipo,
      instituicao: instituicao.trim(),
      saldo_centavos: cartao ? saldoDoCartao(valorCentavos) : valorCentavos,
      limite_centavos: cartao ? limite : null,
    };
    try {
      const salva = conta
        ? await editar.mutateAsync({ id: conta.id, ...dados })
        : await criar.mutateAsync(dados);
      aoConcluir(salva, conta ? 'salva' : 'criada');
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      setErros({
        nome: campos.nome,
        saldo: campos.saldo_centavos,
        limite: campos.limite_centavos,
        geral:
          campos.nome || campos.saldo_centavos || campos.limite_centavos
            ? undefined
            : mensagemAmigavel(erro),
      });
    }
  };

  const alternarAtiva = async () => {
    if (!conta) return;
    const ativa = conta.ativa === false;
    try {
      const salva = await editar.mutateAsync({ id: conta.id, ativa });
      aoConcluir(salva, ativa ? 'reativada' : 'desativada');
    } catch (erro) {
      setErros({ geral: mensagemAmigavel(erro) });
    }
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
      className="flex flex-col gap-4"
    >
      <GrupoCampos>
        <Linha rotulo="Tipo">
          {(id) => (
            <SelecaoLinha
              id={id}
              value={tipo}
              onChange={(e) => trocarTipo(e.target.value as TipoConta)}
            >
              {TIPOS_CONTA.map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_CONTA[t]}
                </option>
              ))}
            </SelecaoLinha>
          )}
        </Linha>
        <Linha rotulo="Nome" erro={erros.nome}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={nome}
              maxLength={80}
              autoComplete="off"
              aria-invalid={erros.nome ? true : undefined}
              onChange={(e) => {
                setNome(e.target.value);
                setNomeEditado(true);
              }}
            />
          )}
        </Linha>
        <Linha rotulo="Banco (opcional)">
          {(id) => (
            <EntradaLinha
              id={id}
              value={instituicao}
              maxLength={80}
              placeholder="Ex.: Nubank"
              autoComplete="off"
              onChange={(e) => setInstituicao(e.target.value)}
            />
          )}
        </Linha>
        <Linha
          rotulo={cartao ? 'Fatura em aberto' : conta ? 'Saldo atual' : 'Saldo inicial'}
          erro={erros.saldo}
        >
          {(id) => (
            <EntradaValorLinha
              id={id}
              valor={valor}
              aoMudar={setValor}
              permitirNegativo={!cartao}
              aria-invalid={erros.saldo ? true : undefined}
            />
          )}
        </Linha>
        {cartao && (
          <Linha rotulo="Limite (opcional)" erro={erros.limite}>
            {(id) => <EntradaValorLinha id={id} valor={limite} aoMudar={setLimite} />}
          </Linha>
        )}
      </GrupoCampos>
      <p className="px-1 text-xs text-secundario">
        {cartao
          ? 'Gastos lançados no cartão aumentam a fatura. O cartão não entra no saldo de hoje.'
          : 'Depois disso, o saldo acompanha as entradas e saídas que você lançar. Saldo negativo: comece com "-".'}
      </p>
      {erros.geral && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={salvando}>
        {conta ? 'Salvar' : 'Adicionar conta'}
      </Botao>
      {conta && (
        <Botao
          variante="secundario"
          larguraTotal
          disabled={salvando}
          onClick={() => void alternarAtiva()}
        >
          {conta.ativa === false ? 'Reativar conta' : 'Desativar conta'}
        </Botao>
      )}
    </form>
  );
}
