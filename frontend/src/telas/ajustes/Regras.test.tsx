import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, regra } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Regras } from './Regras';

const REGRAS = [
  regra({ id: 'r-uber', valor: 'uber', categoria: 'cat-tra', prioridade: 2 }),
  regra({ id: 'r-mercado', valor: 'pao de acucar', categoria: 'cat-mer', prioridade: 1 }),
];

function abrir() {
  return renderizarRotas([{ path: '/ajustes/regras', element: <Regras /> }], {
    inicial: '/ajustes/regras',
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(regras = REGRAS) {
  return apiFalsa({
    'GET /api/v1/regras/': () => pagina(regras),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'POST /api/v1/regras/': ({ corpo }) => regra({ id: 'nova', ...(corpo as object) }),
    'POST /api/v1/regras/previa/': () => ({
      total: 12,
      mudariam: 8,
      exemplos: [
        {
          id: 't1',
          data: '2026-11-20',
          descricao: 'IFOOD *RESTAURANTE',
          valor_centavos: 4590,
          tipo: 'saida',
        },
      ],
    }),
    'POST /api/v1/regras/reordenar/': () => undefined,
    'POST /api/v1/regras/aplicar/': () => ({ alteradas: 8 }),
    'DELETE /api/v1/regras/:id/': () => undefined,
  });
}

describe('Regras', () => {
  it('lista na ordem em que valem e reordena com ↑/↓', async () => {
    const { de } = api();
    abrir();
    const lista = await screen.findByRole('list', { name: 'Regras' });
    expect(
      within(lista)
        .getAllByText(/^(Contém|Começa)/)
        .map((e) => e.textContent),
    ).toEqual(['Contém “uber”', 'Contém “pao de acucar”']);
    expect(screen.getByRole('button', { name: 'Subir Contém “uber”' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Subir Contém “pao de acucar”' }));
    await waitFor(() => expect(de('POST /api/v1/regras/reordenar/')).toHaveLength(1));
    expect(de('POST /api/v1/regras/reordenar/')[0]!.corpo).toEqual({
      ids: ['r-mercado', 'r-uber'],
    });
  });

  it('cria uma regra vendo a prévia; ela fica acima das outras', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova regra' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova regra' });
    await userEvent.type(within(painel).getByLabelText('Texto'), 'ifood');
    await userEvent.click(within(painel).getByRole('button', { name: /Categoria/ }));
    const seletor = await screen.findByRole('dialog', { name: 'Categoria' });
    await userEvent.click(within(seletor).getByRole('button', { name: 'Alimentação' }));

    expect(
      await within(painel).findByText(
        'Pegaria 12 transações (8 mudariam de categoria).',
        {},
        {
          timeout: 2000,
        },
      ),
    ).toBeInTheDocument();
    expect(within(painel).getByText(/IFOOD \*RESTAURANTE/)).toBeInTheDocument();
    const previa = de('POST /api/v1/regras/previa/').at(-1)!;
    expect(previa.corpo).toEqual({ operador: 'contem', valor: 'ifood', categoria: 'cat-ali' });

    await userEvent.click(within(painel).getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(de('POST /api/v1/regras/')).toHaveLength(1));
    expect(de('POST /api/v1/regras/')[0]!.corpo).toEqual({
      campo: 'descricao',
      operador: 'contem',
      valor: 'ifood',
      categoria: 'cat-ali',
      prioridade: 3,
    });
  });

  it('exige texto e categoria', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova regra' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova regra' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Criar regra' }));
    expect(within(painel).getByText('Informe o texto da descrição.')).toBeInTheDocument();
    expect(within(painel).getByText('Escolha a categoria.')).toBeInTheDocument();
    expect(de('POST /api/v1/regras/')).toHaveLength(0);
  });

  it('aplica às transações existentes e avisa quantas mudaram', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aplicar às transações existentes' }),
    );
    await waitFor(() => expect(de('POST /api/v1/regras/aplicar/')).toHaveLength(1));
    expect(await screen.findByText('8 transações mudaram de categoria.')).toBeInTheDocument();
  });

  it('sem regras, explica e oferece criar', async () => {
    api([]);
    abrir();
    expect(await screen.findByText('Nenhuma regra ainda')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Aplicar às transações existentes' }),
    ).not.toBeInTheDocument();
  });
});
