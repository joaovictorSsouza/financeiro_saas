import { useState } from 'react';

import type { Conta } from '@/api/consultas';
import { useCriarConta, useEditarConta } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import {
  NOME_PADRAO_CONTA,
  ROTULO_TIPO_CONTA,
  TIPOS_CONTA,
  ehCartao,
  faturaDoCartao,
  saldoDoCartao,
  type TipoConta,
} from '@/lib/contas';
import { formatarCentavos } from '@/lib/dinheiro';
import { Botao } from '@/ui/Botao';
import { EntradaLinha, EntradaValorLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';

type FormContaProps = {
  /** Sem conta: criação. */
  conta?: Conta | undefined;
  tipoInicial?: TipoConta;
  aoConcluir: (conta: Conta, acao: AcaoConta) => void;
  /** Só no cartão já cadastrado: abre o "Pagar fatura". */
  aoPagarFatura?: (() => void) | undefined;
  /** Só na conta já cadastrada: abre o "Ajustar saldo" (o único jeito de mudar o saldo). */
  aoAjustarSaldo?: (() => void) | undefined;
};

export type AcaoConta = 'criada' | 'salva' | 'desativada' | 'reativada';

type Erros = Partial<Record<'nome' | 'saldo' | 'limite' | 'dias' | 'geral', string>>;

/** "" → null; "5" → 5; fora de 1 a 31 → NaN (inválido). */
function lerDia(texto: string): number | null {
  if (!texto.trim()) return null;
  const dia = Number(texto);
  return Number.isInteger(dia) && dia >= 1 && dia <= 31 ? dia : Number.NaN;
}

/**
 * Formulário de conta manual. No cartão, o usuário informa a fatura em aberto (positiva) e
 * o app grava o saldo negativo, que é como os gastos no cartão movem o saldo. O saldo só é
 * informado na criação; depois, só muda pelo "Ajustar saldo" (a edição não o envia).
 */
export function FormConta({
  conta,
  tipoInicial = 'corrente',
  aoConcluir,
  aoPagarFatura,
  aoAjustarSaldo,
}: FormContaProps) {
  const criar = useCriarConta(ERRO_NO_FORMULARIO);
  const editar = useEditarConta(ERRO_NO_FORMULARIO);
  const [tipo, setTipo] = useState<TipoConta>(conta?.tipo ?? tipoInicial);
  const [nome, setNome] = useState(conta?.nome ?? NOME_PADRAO_CONTA[tipoInicial]);
  const [nomeEditado, setNomeEditado] = useState(Boolean(conta));
  const [instituicao, setInstituicao] = useState(conta?.instituicao ?? '');
  // Conta nova: campo vazio (placeholder "0,00"), para o usuário só digitar.
  const [valor, setValor] = useState<number | null>(null);
  const [limite, setLimite] = useState<number | null>(conta?.limite_centavos ?? null);
  const [fechamento, setFechamento] = useState(String(conta?.dia_fechamento ?? ''));
  const [vencimento, setVencimento] = useState(String(conta?.dia_vencimento ?? ''));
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
    const diaFechamento = cartao ? lerDia(fechamento) : null;
    const diaVencimento = cartao ? lerDia(vencimento) : null;
    if (Number.isNaN(diaFechamento) || Number.isNaN(diaVencimento)) {
      novosErros.dias = 'Use dias de 1 a 31.';
    } else if ((diaFechamento === null) !== (diaVencimento === null)) {
      novosErros.dias = 'Informe o fechamento e o vencimento juntos (ou deixe os dois vazios).';
    }
    setErros(novosErros);
    if (Object.keys(novosErros).length > 0) return;

    const valorCentavos = valor ?? 0;
    const dados = {
      nome: nome.trim(),
      tipo,
      instituicao: instituicao.trim(),
      limite_centavos: cartao ? limite : null,
      dia_fechamento: diaFechamento,
      dia_vencimento: diaVencimento,
    };
    try {
      const salva = conta
        ? await editar.mutateAsync({ id: conta.id, ...dados })
        : await criar.mutateAsync({
            ...dados,
            saldo_centavos: cartao ? saldoDoCartao(valorCentavos) : valorCentavos,
          });
      aoConcluir(salva, conta ? 'salva' : 'criada');
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      setErros({
        nome: campos.nome,
        saldo: campos.saldo_centavos,
        limite: campos.limite_centavos,
        dias: campos.dia_vencimento ?? campos.dia_fechamento,
        geral:
          campos.nome ||
          campos.saldo_centavos ||
          campos.limite_centavos ||
          campos.dia_vencimento ||
          campos.dia_fechamento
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
        {conta ? (
          <Linha rotulo={ehCartao(conta) ? 'Fatura em aberto' : 'Saldo atual'}>
            {(id) => (
              <output id={id} className="num text-base">
                {formatarCentavos(
                  ehCartao(conta)
                    ? faturaDoCartao(conta.saldo_centavos ?? 0)
                    : (conta.saldo_centavos ?? 0),
                )}
              </output>
            )}
          </Linha>
        ) : (
          <Linha rotulo={cartao ? 'Fatura em aberto' : 'Saldo de hoje'} erro={erros.saldo}>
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
        )}
        {cartao && (
          <Linha rotulo="Limite (opcional)" erro={erros.limite}>
            {(id) => <EntradaValorLinha id={id} valor={limite} aoMudar={setLimite} />}
          </Linha>
        )}
        {cartao && (
          <>
            <Linha rotulo="Fecha no dia" erro={erros.dias}>
              {(id) => (
                <EntradaLinha
                  id={id}
                  inputMode="numeric"
                  maxLength={2}
                  placeholder="Ex.: 5"
                  value={fechamento}
                  aria-invalid={erros.dias ? true : undefined}
                  onChange={(e) => setFechamento(e.target.value.replace(/\D/g, ''))}
                />
              )}
            </Linha>
            <Linha rotulo="Vence no dia">
              {(id) => (
                <EntradaLinha
                  id={id}
                  inputMode="numeric"
                  maxLength={2}
                  placeholder="Ex.: 15"
                  value={vencimento}
                  aria-invalid={erros.dias ? true : undefined}
                  onChange={(e) => setVencimento(e.target.value.replace(/\D/g, ''))}
                />
              )}
            </Linha>
          </>
        )}
      </GrupoCampos>
      <p className="px-1 text-xs text-secundario">
        {cartao
          ? 'Gastos no cartão aumentam a fatura e saem da conta corrente no vencimento (com os dias informados; sem eles, no fim do mês). O cartão não entra no saldo de hoje.'
          : conta
            ? 'O saldo acompanha as entradas e saídas que você lança. Se ele não bater com o banco, use "Ajustar saldo".'
            : 'O saldo de hoje, como está no banco. Depois disso, ele acompanha as entradas e saídas que você lançar. Lançamentos com data futura só entram no saldo quando a data chegar. Saldo negativo: comece com "-".'}
      </p>
      {erros.geral && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={salvando}>
        {conta ? 'Salvar' : 'Adicionar conta'}
      </Botao>
      {conta && aoAjustarSaldo && conta.manual && conta.ativa !== false && (
        <Botao variante="secundario" larguraTotal onClick={aoAjustarSaldo}>
          Ajustar saldo
        </Botao>
      )}
      {conta && cartao && aoPagarFatura && conta.ativa !== false && (
        <Botao variante="secundario" larguraTotal onClick={aoPagarFatura}>
          Pagar fatura
        </Botao>
      )}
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
