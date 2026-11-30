import type { Categoria } from '@/api/consultas';

import {
  CONTRASTE_MINIMO,
  CORES_DESIGN,
  MapaCategorias,
  PALETA_CATEGORIAS,
  contraste,
  corPorNome,
  corSalvaValida,
  ordenarCategorias,
} from './categorias';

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

describe('cor salva x paleta do design', () => {
  it('usa a cor salva da raiz, e a subcategoria herda', () => {
    const mapa = new MapaCategorias([
      cat({ id: 'ali', nome: 'Alimentação', cor: '#B79BFF' }),
      cat({ id: 'mer', nome: 'Mercado', categoria_pai: 'ali', cor: '#FF8A6B' }),
    ]);
    expect(mapa.cor('ali')).toBe('#B79BFF');
    expect(mapa.cor('mer')).toBe('#B79BFF');
  });

  it('cai na paleta do design sem cor escolhida ou sem contraste', () => {
    const mapa = new MapaCategorias([
      cat({ id: 'a', nome: 'Alimentação', cor: '#9E9E9E' }),
      cat({ id: 'b', nome: 'Moradia', cor: '#000000' }),
      cat({ id: 'c', nome: 'Saúde', cor: 'vermelho' }),
      cat({ id: 'd', nome: 'Lazer' }),
    ]);
    expect(['a', 'b', 'c', 'd'].map((id) => mapa.cor(id))).toEqual([
      CORES_DESIGN.amarelo,
      CORES_DESIGN.lima,
      CORES_DESIGN.coral,
      CORES_DESIGN.roxo,
    ]);
  });

  it('a paleta tem contraste suficiente no tema escuro e cores únicas', () => {
    for (const { cor, nome } of PALETA_CATEGORIAS) {
      expect(contraste(cor, '#171B1F'), nome).toBeGreaterThanOrEqual(CONTRASTE_MINIMO);
      expect(corSalvaValida(cor), nome).toBe(true);
    }
    expect(new Set(PALETA_CATEGORIAS.map((p) => p.cor)).size).toBe(PALETA_CATEGORIAS.length);
  });

  it('contraste WCAG', () => {
    expect(contraste('#FFFFFF', '#000000')).toBeCloseTo(21, 0);
    expect(contraste('#000000', '#000000')).toBe(1);
  });
});

it('árvore completa inclui as desativadas, depois das ativas', () => {
  const mapa = new MapaCategorias([
    cat({ id: 'velha', nome: 'Antiga', ativa: false }),
    cat({ id: 'ali', nome: 'Alimentação' }),
    cat({ id: 'off', nome: 'Feira', categoria_pai: 'ali', ativa: false }),
    cat({ id: 'mer', nome: 'Mercado', categoria_pai: 'ali' }),
  ]);
  expect(mapa.arvoreCompleta('gasto').map((g) => [g.raiz.id, g.filhas.map((f) => f.id)])).toEqual([
    ['ali', ['mer', 'off']],
    ['velha', []],
  ]);
});
