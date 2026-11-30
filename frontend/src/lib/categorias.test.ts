import type { Categoria } from '@/api/consultas';

import { CORES_DESIGN, MapaCategorias, corPorNome, ordenarCategorias } from './categorias';

function cat(parcial: Partial<Categoria> & { id: string; nome: string }): Categoria {
  return {
    criado_em: '',
    atualizado_em: '',
    tipo: 'gasto',
    ativa: true,
    categoria_pai: null,
    ...parcial,
  };
}

describe('categorias', () => {
  it('cores do design pelo nome, sem acento nem caixa', () => {
    expect(corPorNome('Moradia')).toBe(CORES_DESIGN.lima);
    expect(corPorNome('ALIMENTAÇÃO')).toBe(CORES_DESIGN.amarelo);
    expect(corPorNome('Saúde')).toBe(CORES_DESIGN.coral);
    expect(corPorNome(null)).toBe(CORES_DESIGN.cinza);
  });

  it('categoria nova tem cor estável', () => {
    expect(corPorNome('Pets')).toBe(corPorNome('pets'));
  });

  it('ordem do design, com "Outros" por último', () => {
    const nomes = ordenarCategorias(
      ['Outros', 'Pets', 'Moradia', 'Alimentação', 'Transporte'].map((nome) => ({ nome })),
    ).map((c) => c.nome);
    expect(nomes).toEqual(['Alimentação', 'Transporte', 'Moradia', 'Pets', 'Outros']);
  });

  it('subcategoria herda a cor da raiz e a árvore separa por tipo', () => {
    const mapa = new MapaCategorias([
      cat({ id: 'ali', nome: 'Alimentação' }),
      cat({ id: 'mer', nome: 'Mercado', categoria_pai: 'ali' }),
      cat({ id: 'sal', nome: 'Salário', tipo: 'receita' }),
      cat({ id: 'velha', nome: 'Velha', ativa: false }),
    ]);
    expect(mapa.cor('mer')).toBe(CORES_DESIGN.amarelo);
    expect(mapa.raiz('mer')?.id).toBe('ali');
    expect(mapa.arvore('gasto')).toEqual([
      { raiz: mapa.buscar('ali'), filhas: [mapa.buscar('mer')] },
    ]);
    expect(mapa.arvore('receita').map((g) => g.raiz.nome)).toEqual(['Salário']);
  });
});
