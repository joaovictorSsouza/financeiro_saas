import {
  CreditCard,
  Landmark,
  PiggyBank,
  Wallet,
  WalletCards,
  type LucideIcon,
} from 'lucide-react';

import type { TipoConta } from '@/lib/contas';

export const ICONE_TIPO_CONTA: Record<TipoConta, LucideIcon> = {
  corrente: Landmark,
  poupanca: PiggyBank,
  cartao_credito: CreditCard,
  carteira: Wallet,
  outro: WalletCards,
};
