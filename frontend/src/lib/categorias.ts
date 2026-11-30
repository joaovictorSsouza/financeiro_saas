import type { Categoria } from '@/api/consultas';

import { normalizar } from './texto';

/**
 * Cores das categorias como no dashboard de referência (docs/design/telas/Main.dc.html).
 * A API guarda uma cor por categoria, mas as padrão usam a paleta antiga do backend; no app
 * vale a paleta do design, pelo nome da categoria raiz. Categorias criadas pelo usuário
 * recebem uma cor estável da paleta, sorteada pelo nome.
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
    return raiz ? corPorNome(raiz.nome) : COR_SEM_CATEGORIA;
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
