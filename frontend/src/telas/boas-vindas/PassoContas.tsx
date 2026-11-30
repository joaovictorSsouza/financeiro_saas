import { useState } from 'react';
import { useNavigate } from 'react-router';

import { useContas, type Conta } from '@/api/consultas';
import { NOME_PADRAO_CONTA, type TipoConta } from '@/lib/contas';
import { Botao } from '@/ui/Botao';
import { Carregando } from '@/ui/Estados';
import { ICONE_TIPO_CONTA } from '@/ui/iconesConta';
import { Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { FormConta } from '../contas/FormConta';
import { ItemConta } from '../contas/ItemConta';
import { Atalho, LayoutBoasVindas } from './LayoutBoasVindas';

const ATALHOS: TipoConta[] = ['corrente', 'poupanca', 'cartao_credito', 'carteira'];

type Edicao = { tipo: TipoConta } | { conta: Conta } | null;

/** Primeiro acesso, passo 1: cadastrar as contas manuais com o saldo inicial. */
export function PassoContas() {
  const navegar = useNavigate();
  const { data: contas, isPending } = useContas();
  const [edicao, setEdicao] = useState<Edicao>(null);
  const temConta = (contas?.length ?? 0) > 0;

  return (
    <LayoutBoasVindas
      passo={1}
      titulo="Boas-vindas! Quais contas você usa?"
      descricao="Cadastre suas contas com o saldo de hoje. Os lançamentos que você fizer depois atualizam os saldos sozinhos."
      rodape={
        <Botao larguraTotal disabled={!temConta} onClick={() => void navegar('/boas-vindas/fixas')}>
          {temConta ? 'Continuar' : 'Adicione pelo menos uma conta'}
        </Botao>
      }
    >
      <div className="grid grid-cols-2 gap-2.5">
        {ATALHOS.map((tipo) => {
          const Icone = ICONE_TIPO_CONTA[tipo];
          return (
            <Atalho
              key={tipo}
              rotulo={NOME_PADRAO_CONTA[tipo]}
              icone={<Icone className="size-6" strokeWidth={1.8} />}
              onClick={() => setEdicao({ tipo })}
            />
          );
        })}
      </div>

      {isPending ? (
        <Carregando linhas={1} />
      ) : (
        temConta && (
          <>
            <h2 className="px-1 text-xs text-secundario">Suas contas</h2>
            <Lista aria-label="Contas cadastradas">
              {contas?.map((conta) => (
                <ItemConta key={conta.id} conta={conta} aoTocar={() => setEdicao({ conta })} />
              ))}
            </Lista>
          </>
        )
      )}

      <Sheet
        aberto={edicao !== null}
        aoFechar={() => setEdicao(null)}
        titulo={edicao && 'conta' in edicao ? 'Editar conta' : 'Nova conta'}
      >
        {edicao && (
          <FormConta
            key={'conta' in edicao ? edicao.conta.id : edicao.tipo}
            conta={'conta' in edicao ? edicao.conta : undefined}
            tipoInicial={'tipo' in edicao ? edicao.tipo : undefined}
            aoConcluir={() => setEdicao(null)}
          />
        )}
      </Sheet>
    </LayoutBoasVindas>
  );
}
