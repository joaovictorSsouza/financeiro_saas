import { Plus, Wallet } from 'lucide-react';
import { useState } from 'react';

import { useContas, type Conta } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { contasAtivas, ehCartao } from '@/lib/contas';
import { formatarCentavos, somarCentavos } from '@/lib/dinheiro';
import { Botao, BotaoIcone } from '@/ui/Botao';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta, Vazio } from '@/ui/Estados';
import { Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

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
  { modo: 'nova' } | { modo: 'editar'; conta: Conta } | { modo: 'pagar'; conta: Conta } | null;

const TITULOS = { nova: 'Nova conta', editar: 'Editar conta', pagar: 'Pagar fatura' };

export function MinhasContas() {
  const consulta = useContas();
  const avisar = useAvisar();
  const [edicao, setEdicao] = useState<Edicao>(null);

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
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao ? TITULOS[edicao.modo] : ''}
      >
        {edicao?.modo === 'pagar' && (
          <PagarFatura
            key={`pagar-${edicao.conta.id}`}
            cartao={edicao.conta}
            contas={consulta.data ?? []}
            aoConcluir={() => setEdicao(null)}
          />
        )}
        {edicao && edicao.modo !== 'pagar' && (
          <FormConta
            key={edicao.modo === 'editar' ? edicao.conta.id : 'nova'}
            conta={edicao.modo === 'editar' ? edicao.conta : undefined}
            aoConcluir={(_conta, acao) => {
              avisar({ mensagem: MENSAGENS[acao] });
              setEdicao(null);
            }}
            aoPagarFatura={
              edicao.modo === 'editar'
                ? () => setEdicao({ modo: 'pagar', conta: edicao.conta })
                : undefined
            }
          />
        )}
      </Sheet>
    </>
  );
}
