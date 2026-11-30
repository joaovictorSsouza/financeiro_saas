import {
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Ellipsis,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Music,
  PawPrint,
  Pill,
  Plane,
  Repeat,
  Scissors,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Smile,
  Tag,
  TrendingUp,
  Tv,
  UtensilsCrossed,
  Wallet,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { normalizar } from '@/lib/texto';

/**
 * Ícones das categorias. O backend guarda em `icone` nomes de SF Symbols (o padrão do
 * projeto); aqui ficam os equivalentes no lucide. A grade da tela de categorias oferece
 * estes, na ordem.
 */
export const ICONES_CATEGORIA: readonly { simbolo: string; Icone: LucideIcon; rotulo: string }[] = [
  { simbolo: 'house', Icone: House, rotulo: 'Casa' },
  { simbolo: 'fork.knife', Icone: UtensilsCrossed, rotulo: 'Refeição' },
  { simbolo: 'cart', Icone: ShoppingCart, rotulo: 'Mercado' },
  { simbolo: 'cup.and.saucer', Icone: Coffee, rotulo: 'Café' },
  { simbolo: 'bag', Icone: ShoppingBag, rotulo: 'Compras' },
  { simbolo: 'tshirt', Icone: Shirt, rotulo: 'Roupas' },
  { simbolo: 'car', Icone: Car, rotulo: 'Carro' },
  { simbolo: 'fuelpump', Icone: Fuel, rotulo: 'Combustível' },
  { simbolo: 'bus', Icone: Bus, rotulo: 'Ônibus' },
  { simbolo: 'airplane', Icone: Plane, rotulo: 'Viagem' },
  { simbolo: 'cross.case', Icone: HeartPulse, rotulo: 'Saúde' },
  { simbolo: 'pills', Icone: Pill, rotulo: 'Remédios' },
  { simbolo: 'dumbbell', Icone: Dumbbell, rotulo: 'Academia' },
  { simbolo: 'scissors', Icone: Scissors, rotulo: 'Beleza' },
  { simbolo: 'face.smiling', Icone: Smile, rotulo: 'Lazer' },
  { simbolo: 'gamecontroller', Icone: Gamepad2, rotulo: 'Jogos' },
  { simbolo: 'music.note', Icone: Music, rotulo: 'Música' },
  { simbolo: 'tv', Icone: Tv, rotulo: 'Streaming' },
  { simbolo: 'repeat', Icone: Repeat, rotulo: 'Assinatura' },
  { simbolo: 'wifi', Icone: Wifi, rotulo: 'Internet' },
  { simbolo: 'iphone', Icone: Smartphone, rotulo: 'Celular' },
  { simbolo: 'bolt', Icone: Zap, rotulo: 'Energia' },
  { simbolo: 'wrench', Icone: Wrench, rotulo: 'Manutenção' },
  { simbolo: 'book', Icone: BookOpen, rotulo: 'Livros' },
  { simbolo: 'graduationcap', Icone: GraduationCap, rotulo: 'Educação' },
  { simbolo: 'figure.child', Icone: Baby, rotulo: 'Filhos' },
  { simbolo: 'pawprint', Icone: PawPrint, rotulo: 'Pets' },
  { simbolo: 'gift', Icone: Gift, rotulo: 'Presentes' },
  { simbolo: 'creditcard', Icone: CreditCard, rotulo: 'Cartão' },
  { simbolo: 'banknote', Icone: Banknote, rotulo: 'Salário' },
  { simbolo: 'wallet.pass', Icone: Wallet, rotulo: 'Carteira' },
  { simbolo: 'briefcase', Icone: Briefcase, rotulo: 'Trabalho' },
  { simbolo: 'chart.line.uptrend.xyaxis', Icone: TrendingUp, rotulo: 'Investimentos' },
  { simbolo: 'tag', Icone: Tag, rotulo: 'Etiqueta' },
  { simbolo: 'ellipsis.circle', Icone: Ellipsis, rotulo: 'Outros' },
];

const POR_SIMBOLO = new Map(ICONES_CATEGORIA.map((i) => [i.simbolo, i.Icone]));

/** Ícones como no design, pelo nome, para categorias sem ícone escolhido. */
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

export function iconeDaCategoria(nome: string, icone?: string): LucideIcon {
  return (icone ? POR_SIMBOLO.get(icone) : undefined) ?? POR_NOME[normalizar(nome)] ?? Tag;
}

/** O símbolo que a grade mostra como escolhido para uma categoria. */
export function simboloDaCategoria(nome: string, icone?: string): string {
  const Icone = iconeDaCategoria(nome, icone);
  return ICONES_CATEGORIA.find((i) => i.Icone === Icone)?.simbolo ?? 'tag';
}
