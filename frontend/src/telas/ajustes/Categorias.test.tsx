import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina, RespostaFalsa } from '@/test/apiFalsa';
import { CATEGORIAS, categoria } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Categorias } from './Categorias';

const TODAS = [...CATEGORIAS, categoria({ id: 'cat-velha', nome: 'Antiga', ativa: false })];

function abrir() {
  return renderizarRotas([{ path: '/ajustes/categorias', element: <Categorias /> }], {
    inicial: '/ajustes/categorias',
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(extra: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    'GET /api/v1/categorias/': () => pagina(TODAS),
    'POST /api/v1/categorias/': ({ corpo }) =>
      categoria({ id: 'nova', nome: 'x', ...(corpo as object) }),
    'PATCH /api/v1/categorias/:id/': ({ corpo, params }) =>
      categoria({ ...TODAS.find((c) => c.id === params.id)!, ...(corpo as object) }),
    ...extra,
  });
}

describe('Categorias', () => {
  it('lista por tipo, com subcategorias embaixo da pai e as desativadas no fim', async () => {
    api();
    abrir();
    const lista = await screen.findByRole('list', { name: 'Categorias de gasto' });
    const nomes = within(lista)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(nomes).toEqual(['Alimentação', 'Mercado', 'Transporte', 'Moradia', 'AntigaDesativada']);
    await userEvent.click(screen.getByRole('radio', { name: 'Receitas' }));
    const receitas = screen.getByRole('list', { name: 'Categorias de receita' });
    expect(
      within(receitas)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Salário']);
  });

  it('cria uma categoria com ícone da grade e cor da paleta', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova categoria' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova categoria' });
    await userEvent.type(within(painel).getByLabelText('Nome'), 'Pets');
    await userEvent.click(within(painel).getByRole('button', { name: 'Pets' }));
    await userEvent.click(within(painel).getByRole('button', { name: 'Roxo' }));
    expect(within(painel).getByRole('button', { name: 'Roxo' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar categoria' }));

    await waitFor(() => expect(de('POST /api/v1/categorias/')).toHaveLength(1));
    expect(de('POST /api/v1/categorias/')[0]!.corpo).toEqual({
      nome: 'Pets',
      icone: 'pawprint',
      categoria_pai: null,
      tipo: 'gasto',
      cor: '#B79BFF',
    });
    expect(await screen.findByText('Categoria adicionada.')).toBeInTheDocument();
  });

  it('subcategoria usa a cor da pai (sem paleta)', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova categoria' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova categoria' });
    await userEvent.type(within(painel).getByLabelText('Nome'), 'Feira');
    await userEvent.selectOptions(within(painel).getByLabelText('Dentro de'), 'cat-ali');
    expect(within(painel).queryByRole('button', { name: 'Roxo' })).not.toBeInTheDocument();
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar categoria' }));
    await waitFor(() => expect(de('POST /api/v1/categorias/')).toHaveLength(1));
    expect(de('POST /api/v1/categorias/')[0]!.corpo).toMatchObject({
      categoria_pai: 'cat-ali',
      cor: '#F3C96B', // a cor de Alimentação (a fixture não tem cor válida: paleta do design)
    });
  });

  it('categoria em uso não é apagada: mostra a mensagem e oferece desativar', async () => {
    const { de } = api({
      'DELETE /api/v1/categorias/:id/': () =>
        new RespostaFalsa(409, {
          detail: 'Esta categoria tem 12 transações. Desative-a em vez de apagar.',
        }),
    });
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Transporte/ }));
    const painel = await screen.findByRole('dialog', { name: 'Editar categoria' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Apagar categoria' }));
    await userEvent.click(within(painel).getByRole('button', { name: 'Apagar' }));
    expect(await within(painel).findByText(/tem 12 transações/)).toBeInTheDocument();
    await userEvent.click(within(painel).getByRole('button', { name: 'Desativar categoria' }));
    await waitFor(() => expect(de('PATCH /api/v1/categorias/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/categorias/:id/')[0]!.corpo).toEqual({ ativa: false });
    expect(await screen.findByText('Categoria desativada.')).toBeInTheDocument();
  });

  it('reativa uma desativada e edita nome e ícone', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Antiga/ }));
    let painel = await screen.findByRole('dialog', { name: 'Editar categoria' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(de('PATCH /api/v1/categorias/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/categorias/:id/')[0]!.corpo).toEqual({ ativa: true });

    await userEvent.click(await screen.findByRole('button', { name: /Moradia/ }));
    painel = await screen.findByRole('dialog', { name: 'Editar categoria' });
    expect(within(painel).getByRole('button', { name: 'Casa' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const nome = within(painel).getByLabelText('Nome');
    await userEvent.clear(nome);
    await userEvent.type(nome, 'Casa');
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(de('PATCH /api/v1/categorias/:id/')).toHaveLength(2));
    expect(de('PATCH /api/v1/categorias/:id/')[1]!.corpo).toMatchObject({
      nome: 'Casa',
      icone: 'house',
    });
  });
});
