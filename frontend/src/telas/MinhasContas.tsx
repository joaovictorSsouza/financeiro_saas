import { Wallet } from 'lucide-react';

import { Cabecalho } from '@/ui/Cabecalho';
import { Vazio } from '@/ui/Estados';

export function MinhasContas() {
  return (
    <>
      <Cabecalho titulo="Minhas contas" voltarPara="/ajustes" />
      <Vazio
        icone={<Wallet className="size-6" />}
        titulo="Nenhuma conta ainda"
        descricao="Cadastre sua conta corrente, poupança, cartão e carteira com o saldo inicial."
      />
    </>
  );
}
