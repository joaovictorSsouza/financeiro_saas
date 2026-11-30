import type { Categoria } from '@/api/consultas';

import { normalizar } from './texto';

/**
 * Cores das categorias. O app usa a cor salva na API (escolhida na paleta abaixo, na tela de
 * categorias). A paleta do design (docs/design/telas/Main.dc.html), pelo nome da categoria
 * raiz, fica como alternativa quando a cor salva é a genérica do backend (`#9E9E9E`) ou não
 * tem contraste no tema escuro. A subcategoria usa a cor da pai.
 */
export const CORES_DESIGN = {
  lima: '#C6F36B',
  amarelo: '#F3C96B',
  azul: '#6BC4F3',
  roxo: '#B79BFF',
  coral: '#FF8A6B',
  cinza: '#5B6570',
  rosa: '#F39BCF',
  verdeAgua: '#6BE3C4',
  indigo: '#8FA2FF',
  verde: '#8FD36B',
} as const;

export const COR_SEM_CATEGORIA = CORES_DESIGN.cinza;

/** Fundo dos cartões (token `cartao`), onde as cores das categorias aparecem. */
const FUNDO_CARTAO = '#171B1F';
/** Contraste mínimo de elementos gráficos (WCAG 1.4.11). */
export const CONTRASTE_MINIMO = 3;
/** Cor que o backend dá a uma categoria sem cor escolhida. */
const COR_GENERICA = '#9E9E9E';

/** Paleta da tela de categorias: as cores do design, todas com contraste ≥ 3:1 no cartão. */
export const PALETA_CATEGORIAS: readonly { cor: string; nome: string }[] = [
  { cor: CORES_DESIGN.lima, nome: 'Lima' },
  { cor: CORES_DESIGN.verde, nome: 'Verde' },
  { cor: CORES_DESIGN.verdeAgua, nome: 'Verde-água' },
  { cor: CORES_DESIGN.azul, nome: 'Azul' },
  { cor: CORES_DESIGN.indigo, nome: 'Índigo' },
  { cor: CORES_DESIGN.roxo, nome: 'Roxo' },
  { cor: CORES_DESIGN.rosa, nome: 'Rosa' },
  { cor: CORES_DESIGN.coral, nome: 'Coral' },
  { cor: '#FFB36B', nome: 'Laranja' },
  { cor: CORES_DESIGN.amarelo, nome: 'Amarelo' },
  { cor: '#D9C7A7', nome: 'Areia' },
  { cor: '#8C97A2', nome: 'Cinza' },
];

function canal(valor: number): number {
  const c = valor / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminancia(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

/** Contraste WCAG entre duas cores `#RRGGBB`. */
export function contraste(a: string, b: string): number {
  const [clara, escura] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (clara + 0.05) / (escura + 0.05);
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A cor salva serve? (escolhida, válida e com contraste no cartão) */
export function corSalvaValida(cor: string | null | undefined): cor is string {
  return (
    !!cor &&
    HEX.test(cor) &&
    cor.toUpperCase() !== COR_GENERICA &&
    contraste(cor, FUNDO_CARTAO) >= CONTRASTE_MINIMO
  );
}

const COR_POR_NOME: Record<string, string> = {
  moradia: CORES_DESIGN.lima,
  alimentacao: CORES_DESIGN.amarelo,
  transporte: CORES_DESIGN.azul,
  lazer: CORES_DESIGN.roxo,
  saude: CORES_DESIGN.coral,
  outros: CORES_DESIGN.cinza,
  compras: CORES_DESIGN.rosa,
  assinaturas: CORES_DESIGN.indigo,
  educacao: CORES_DESIGN.verdeAgua,
  salario: CORES_DESIGN.lima,
  'outras receitas': CORES_DESIGN.verde,
};

const PALETA_EXTRA = [
  CORES_DESIGN.azul,
  CORES_DESIGN.roxo,
  CORES_DESIGN.amarelo,
  CORES_DESIGN.rosa,
  CORES_DESIGN.verdeAgua,
  CORES_DESIGN.indigo,
  CORES_DESIGN.coral,
  CORES_DESIGN.verde,
];

function hash(texto: string): number {
  let h = 0;
  for (const caractere of texto) h = (h * 31 + caractere.charCodeAt(0)) >>> 0;
  return h;
}

/** Cor de uma categoria pelo nome da raiz (subcategoria herda a cor da pai). */
export function corPorNome(nomeDaRaiz: string | null | undefined): string {
  if (!nomeDaRaiz) return COR_SEM_CATEGORIA;
  const chave = normalizar(nomeDaRaiz);
  return (
    COR_POR_NOME[chave] ?? PALETA_EXTRA[hash(chave) % PALETA_EXTRA.length] ?? COR_SEM_CATEGORIA
  );
}

/** Ordem da grade do lançamento rápido (como no design); as demais vêm depois, por nome. */
const ORDEM_PREFERIDA = [
  'alimentacao',
  'transporte',
  'moradia',
  'lazer',
  'saude',
  'compras',
  'assinaturas',
  'educacao',
  'salario',
  'outras receitas',
];

function posicao(nome: string): number {
  const chave = normalizar(nome);
  if (chave === 'outros') return ORDEM_PREFERIDA.length + 1;
  const indice = ORDEM_PREFERIDA.indexOf(chave);
  return indice === -1 ? ORDEM_PREFERIDA.length : indice;
}

export function ordenarCategorias<T extends { nome: string }>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => {
    const diferenca = posicao(a.nome) - posicao(b.nome);
    // "Outros" sempre por último; entre as não listadas, ordem alfabética.
    return diferenca !== 0 ? diferenca : a.nome.localeCompare(b.nome, 'pt-BR');
  });
}

export type TipoCategoria = Categoria['tipo'];

/** Acesso rápido às categorias do usuário: por id, raiz, cor e árvore por tipo. */
export class MapaCategorias {
  private readonly porId: Map<string, Categoria>;

  constructor(readonly todas: readonly Categoria[]) {
    this.porId = new Map(todas.map((c) => [c.id, c]));
  }

  buscar(id: string | null | undefined): Categoria | undefined {
    return id ? this.porId.get(id) : undefined;
  }

  raiz(id: string | null | undefined): Categoria | undefined {
    const categoria = this.buscar(id);
    if (!categoria) return undefined;
    return categoria.categoria_pai
      ? (this.buscar(categoria.categoria_pai) ?? categoria)
      : categoria;
  }

  cor(id: string | null | undefined): string {
    const raiz = this.raiz(id);
    if (!raiz) return COR_SEM_CATEGORIA;
    return corSalvaValida(raiz.cor) ? raiz.cor : corPorNome(raiz.nome);
  }

  /** Todas as raízes do tipo (ativas primeiro, depois as desativadas), com todas as
   * subcategorias: a tela de categorias mostra também as desativadas. */
  arvoreCompleta(tipo: TipoCategoria): { raiz: Categoria; filhas: Categoria[] }[] {
    const doTipo = this.todas.filter((c) => (c.tipo ?? 'gasto') === tipo);
    const ativasPrimeiro = (lista: Categoria[]) => {
      const ordenadas = ordenarCategorias(lista);
      return [
        ...ordenadas.filter((c) => c.ativa !== false),
        ...ordenadas.filter((c) => c.ativa === false),
      ];
    };
    return ativasPrimeiro(doTipo.filter((c) => !c.categoria_pai)).map((raiz) => ({
      raiz,
      filhas: ativasPrimeiro(doTipo.filter((c) => c.categoria_pai === raiz.id)),
    }));
  }

  /** Raízes ativas do tipo, cada uma com as subcategorias ativas. */
  arvore(tipo: TipoCategoria): { raiz: Categoria; filhas: Categoria[] }[] {
    const ativas = this.todas.filter((c) => c.ativa !== false && (c.tipo ?? 'gasto') === tipo);
    const raizes = ordenarCategorias(ativas.filter((c) => !c.categoria_pai));
    return raizes.map((raiz) => ({
      raiz,
      filhas: ordenarCategorias(ativas.filter((c) => c.categoria_pai === raiz.id)),
    }));
  }
}
