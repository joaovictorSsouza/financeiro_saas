import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Conta } from '@/api/consultas';
import { ExigeContas } from '@/layout/ExigeContas';
import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, conta } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { PassoContas } from './PassoContas';
import { PassoFixas } from './PassoFixas';

const rotas = [
  { path: '/boas-vindas', element: <PassoContas /> },
  { path: '/boas-vindas/fixas', element: <PassoFixas /> },
  { element: <ExigeContas />, children: [{ path: '/', element: <p>painel</p> }] },
];

describe('primeiro acesso', () => {
  it('sem contas, o app leva ao assistente; cria a conta e segue para as fixas', async () => {
    const contas: Conta[] = [];
    const { de } = apiFalsa({
      'GET /api/v1/contas/': () => pagina(contas),
      'POST /api/v1/contas/': ({ corpo }) => {
        const nova = conta({ id: 'c1', nome: 'x', ...(corpo as object) });
        contas.push(nova);
        return nova;
      },
      'GET /api/v1/recorrencias/': () => pagina([]),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    });
    renderizarRotas(rotas, { inicial: '/', auth: authFalsa({ estado: 'autenticado' }) });

    expect(await screen.findByText('Boas-vindas! Quais contas você usa?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicione pelo menos uma conta' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Carteira' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    expect(within(painel).getByLabelText('Tipo')).toHaveValue('carteira');
    await userEvent.type(within(painel).getByLabelText('Saldo de hoje'), '120');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));
    await waitFor(() =>
      expect(de('POST /api/v1/contas/')[0]?.corpo).toMatchObject({
        tipo: 'carteira',
        nome: 'Carteira',
        saldo_centavos: 12000,
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText('Salário e contas fixas')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pular por agora' }));
    expect(await screen.findByText('painel')).toBeInTheDocument();
  });

  it('com contas, o painel abre direto', async () => {
    apiFalsa({ 'GET /api/v1/contas/': () => pagina([conta({ id: 'c1', nome: 'Itaú' })]) });
    renderizarRotas(rotas, { inicial: '/', auth: authFalsa({ estado: 'autenticado' }) });
    expect(await screen.findByText('painel')).toBeInTheDocument();
  });
});
