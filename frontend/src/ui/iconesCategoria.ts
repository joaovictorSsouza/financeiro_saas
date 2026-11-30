import {
  Banknote,
  BookOpen,
  Car,
  Ellipsis,
  HeartPulse,
  House,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  Smile,
  Tag,
  Tv,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

import { normalizar } from '@/lib/texto';

/** Ícones como no design, pelo nome da categoria. */
const POR_NOME: Record<string, LucideIcon> = {
  alimentacao: UtensilsCrossed,
  mercado: ShoppingCart,
  restaurante: UtensilsCrossed,
  delivery: ShoppingBag,
  transporte: Car,
  moradia: House,
  lazer: Smile,
  saude: HeartPulse,
  compras: ShoppingBag,
  assinaturas: Tv,
  educacao: BookOpen,
  salario: Banknote,
  'outras receitas': Wallet,
  outros: Ellipsis,
};

/** O backend guarda nomes de SF Symbols em `icone`; equivalentes no lucide. */
const POR_SIMBOLO: Record<string, LucideIcon> = {
  house: House,
  'fork.knife': UtensilsCrossed,
  cart: ShoppingCart,
  bag: ShoppingBag,
  car: Car,
  'cross.case': HeartPulse,
  gamecontroller: Smile,
  repeat: Repeat,
  book: BookOpen,
  banknote: Banknote,
  'ellipsis.circle': Ellipsis,
};

export function iconeDaCategoria(nome: string, icone?: string): LucideIcon {
  return POR_NOME[normalizar(nome)] ?? (icone ? POR_SIMBOLO[icone] : undefined) ?? Tag;
}
