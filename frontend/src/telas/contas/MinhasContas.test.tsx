import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CONTAS, conta } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { MinhasContas } from './MinhasContas';

function abrir() {
  return renderizarRotas([{ path: '/ajustes/contas', element: <MinhasContas /> }], {
    inicial: '/ajustes/contas',
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(contas = CONTAS) {
  return apiFalsa({
    'GET /api/v1/contas/': () => pagina(contas),
    'POST /api/v1/contas/': ({ corpo }) => conta({ id: 'nova', nome: 'x', ...(corpo as object) }),
    'PATCH /api/v1/contas/:id/': ({ corpo, params }) =>
      conta({ ...CONTAS.find((c) => c.id === params.id)!, ...(corpo as object) }),
  });
}

describe('Minhas contas', () => {
  it('lista as contas com saldo; cartão mostra a fatura e o disponível; saldo hoje sem cartão', async () => {
    api();
    abrir();
    expect(await screen.findByText('Itaú')).toBeInTheDocument();
    expect(screen.getByText(/disponível R\$\s4\.550/)).toBeInTheDocument();
    expect(screen.getByText(/^R\$\s1\.450,00$/)).toBeInTheDocument(); // fatura
    expect(screen.getAllByText(/^R\$\s4\.820,35$/)).toHaveLength(2); // saldo hoje + Itaú
  });

  it('cria um cartão: a fatura informada vira saldo negativo', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    await userEvent.selectOptions(within(painel).getByLabelText('Tipo'), 'cartao_credito');
    expect(within(painel).getByLabelText('Nome')).toHaveValue('Cartão de crédito');
    await userEvent.type(within(painel).getByLabelText('Fatura em aberto'), '1450');
    await userEvent.type(within(painel).getByLabelText('Limite (opcional)'), '6000');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));

    await waitFor(() => expect(de('POST /api/v1/contas/')).toHaveLength(1));
    expect(de('POST /api/v1/contas/')[0]!.corpo).toEqual({
      nome: 'Cartão de crédito',
      tipo: 'cartao_credito',
      instituicao: '',
      saldo_centavos: -145000,
      limite_centavos: 600000,
    });
    expect(await screen.findByText('Conta adicionada.')).toBeInTheDocument();
  });

  it('conta corrente aceita saldo inicial negativo', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    await userEvent.type(within(painel).getByLabelText('Saldo inicial'), '-250,10');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));
    await waitFor(() =>
      expect(de('POST /api/v1/contas/')[0]?.corpo).toMatchObject({
        saldo_centavos: -25010,
        limite_centavos: null,
      }),
    );
  });

  it('desativa uma conta', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Itaú/ }));
    const painel = await screen.findByRole('dialog', { name: 'Editar conta' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Desativar conta' }));
    await waitFor(() => expect(de('PATCH /api/v1/contas/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/contas/:id/')[0]!.corpo).toEqual({ ativa: false });
    expect(await screen.findByText('Conta desativada.')).toBeInTheDocument();
  });
});
