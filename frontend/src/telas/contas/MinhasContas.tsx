import { Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { useContas, type Conta } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { contasAtivas, ehCartao } from '@/lib/contas';
import { formatarCentavos, somarCentavos } from '@/lib/dinheiro';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta, Vazio } from '@/ui/Estados';
import { Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { AjustarSaldo } from './AjustarSaldo';
import { FormConta, type AcaoConta } from './FormConta';
import { ItemConta } from './ItemConta';
import { PagarFatura } from './PagarFatura';

const MENSAGENS: Record<AcaoConta, string> = {
  criada: 'Conta adicionada.',
  salva: 'Conta salva.',
  desativada: 'Conta desativada.',
  reativada: 'Conta reativada.',
};

type Edicao =
  | { modo: 'nova' }
  | { modo: 'editar'; conta: Conta }
  | { modo: 'pagar'; conta: Conta }
  | { modo: 'ajustar'; conta: Conta }
  | null;

const TITULOS = {
  nova: 'Nova conta',
  editar: 'Editar conta',
  pagar: 'Pagar fatura',
  ajustar: 'Ajustar saldo',
};

export function MinhasContas() {
  const consulta = useContas();
  const avisar = useAvisar();
  const [parametros, setParametros] = useSearchParams();
  const [edicao, setEdicaoLocal] = useState<Edicao>(null);
  // Atalhos do Início: ?ajustar=<id> abre o "Ajustar saldo"; ?editar=<id>, a conta.
  const idAjustar = parametros.get('ajustar');
  const idEditar = parametros.get('editar');
  const contaDoLink = consulta.data?.find((c) => c.id === (idAjustar ?? idEditar));
  const edicaoAtual: Edicao =
    edicao ?? (contaDoLink ? { modo: idAjustar ? 'ajustar' : 'editar', conta: contaDoLink } : null);
  const setEdicao = (nova: Edicao) => {
    if (idAjustar || idEditar) setParametros({}, { replace: true });
    setEdicaoLocal(nova);
  };

  return (
    <>
      <Cabecalho
        titulo="Minhas contas"
        voltarPara="/ajustes"
        direita={
          <BotaoIcone rotulo="Nova conta" onClick={() => setEdicao({ modo: 'nova' })}>
            <Plus aria-hidden className="size-5" />
          </BotaoIcone>
        }
      />
      <EstadoConsulta consulta={consulta}>
        {(contas) => {
          const ativas = contasAtivas(contas);
          const desativadas = contas.filter((c) => c.ativa === false);
          if (contas.length === 0) {
            return (
              <Vazio
                icone={<Wallet className="size-6" />}
                titulo="Nenhuma conta ainda"
                descricao="Cadastre sua conta corrente, poupança, cartão e carteira com o saldo inicial."
                acao={
                  <Botao larguraTotal onClick={() => setEdicao({ modo: 'nova' })}>
                    Adicionar conta
                  </Botao>
                }
              />
            );
          }
          const saldoHoje = somarCentavos(
            ativas.filter((c) => !ehCartao(c)).map((c) => c.saldo_centavos ?? 0),
          );
          return (
            <>
              <section className="flex flex-col gap-1 rounded-cartao bg-cartao p-4">
                <span className="text-xs text-secundario">Saldo hoje (sem cartões)</span>
                <span className="num text-[26px] font-semibold">{formatarCentavos(saldoHoje)}</span>
              </section>
              <Lista aria-label="Contas ativas">
                {ativas.map((conta) => (
                  <ItemConta
                    key={conta.id}
                    conta={conta}
                    aoTocar={() => setEdicao({ modo: 'editar', conta })}
                  />
                ))}
              </Lista>
              {desativadas.length > 0 && (
                <>
                  <h2 className="px-1 pt-1 text-xs text-secundario">Desativadas</h2>
                  <Lista aria-label="Contas desativadas">
                    {desativadas.map((conta) => (
                      <ItemConta
                        key={conta.id}
                        conta={conta}
                        aoTocar={() => setEdicao({ modo: 'editar', conta })}
                      />
                    ))}
                  </Lista>
                </>
              )}
              <p className="px-1 text-xs text-secundario">
                Conta com transações não pode ser apagada: desative-a. Ela some dos lançamentos, mas
                o histórico continua.
              </p>
            </>
          );
        }}
      </EstadoConsulta>

      <Sheet
        aberto={edicaoAtual !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicaoAtual ? TITULOS[edicaoAtual.modo] : ''}
      >
        {edicaoAtual?.modo === 'pagar' && (
          <PagarFatura
            key={`pagar-${edicaoAtual.conta.id}`}
            cartao={edicaoAtual.conta}
            contas={consulta.data ?? []}
            aoConcluir={() => setEdicao(null)}
          />
        )}
        {edicaoAtual?.modo === 'ajustar' && (
          <AjustarSaldo
            key={`ajustar-${edicaoAtual.conta.id}`}
            conta={edicaoAtual.conta}
            aoConcluir={() => setEdicao(null)}
          />
        )}
        {(edicaoAtual?.modo === 'nova' || edicaoAtual?.modo === 'editar') && (
          <FormConta
            key={edicaoAtual.modo === 'editar' ? edicaoAtual.conta.id : 'nova'}
            conta={edicaoAtual.modo === 'editar' ? edicaoAtual.conta : undefined}
            aoConcluir={(_conta, acao) => {
              avisar({ mensagem: MENSAGENS[acao] });
              setEdicao(null);
            }}
            aoPagarFatura={
              edicaoAtual.modo === 'editar'
                ? () => setEdicao({ modo: 'pagar', conta: edicaoAtual.conta })
                : undefined
            }
            aoAjustarSaldo={
              edicaoAtual.modo === 'editar'
                ? () => setEdicao({ modo: 'ajustar', conta: edicaoAtual.conta })
                : undefined
            }
          />
        )}
      </Sheet>
    </>
  );
}
