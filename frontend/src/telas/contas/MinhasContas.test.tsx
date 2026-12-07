import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CONTAS, conta, posicao, resumo } from '@/test/fixtures';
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

  it('cria um cartão: a fatura informada vira saldo negativo, com os dias da fatura', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    await userEvent.selectOptions(within(painel).getByLabelText('Tipo'), 'cartao_credito');
    expect(within(painel).getByLabelText('Nome')).toHaveValue('Cartão de crédito');
    await userEvent.type(within(painel).getByLabelText('Fatura em aberto'), '1450');
    await userEvent.type(within(painel).getByLabelText('Limite (opcional)'), '6000');
    await userEvent.type(within(painel).getByLabelText('Fecha no dia'), '5');
    await userEvent.type(within(painel).getByLabelText('Vence no dia'), '15');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));

    await waitFor(() => expect(de('POST /api/v1/contas/')).toHaveLength(1));
    expect(de('POST /api/v1/contas/')[0]!.corpo).toEqual({
      nome: 'Cartão de crédito',
      tipo: 'cartao_credito',
      instituicao: '',
      saldo_centavos: -145000,
      limite_centavos: 600000,
      dia_fechamento: 5,
      dia_vencimento: 15,
    });
    expect(await screen.findByText('Conta adicionada.')).toBeInTheDocument();
  });

  it('dias da fatura: os dois juntos e de 1 a 31', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    await userEvent.selectOptions(within(painel).getByLabelText('Tipo'), 'cartao_credito');
    await userEvent.type(within(painel).getByLabelText('Vence no dia'), '15');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));
    expect(await within(painel).findByText(/fechamento e o vencimento juntos/)).toBeInTheDocument();
    await userEvent.type(within(painel).getByLabelText('Fecha no dia'), '40');
    await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar conta' }));
    expect(await within(painel).findByText('Use dias de 1 a 31.')).toBeInTheDocument();
    expect(de('POST /api/v1/contas/')).toHaveLength(0);
  });

  it('pagar a fatura do cartão: escolhe a origem e a data (futura vira agendada)', async () => {
    const { de } = apiFalsa({
      'GET /api/v1/contas/': () => pagina(CONTAS),
      'GET /api/v1/contas/:id/fatura/': () => ({
        conta: 'conta-cartao',
        fechamento: '2026-12-05',
        vencimento: '2026-12-15',
        valor_centavos: 98000,
        fechada: false,
        dias_configurados: true,
      }),
      'POST /api/v1/transferencias/': ({ corpo }) => {
        const { data } = corpo as { data: string };
        return { saida: { data }, entrada: { data } };
      },
    });
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Nubank/ }));
    const edicao = await screen.findByRole('dialog', { name: 'Editar conta' });
    await userEvent.click(within(edicao).getByRole('button', { name: 'Pagar fatura' }));
    const painel = await screen.findByRole('dialog', { name: 'Pagar fatura' });
    expect(await within(painel).findByText(/vence em 15 dez: R\$\s980,00/)).toBeInTheDocument();
    expect(within(painel).getByLabelText('Pagar com')).toHaveValue('conta-cc');
    expect(within(painel).getByLabelText('Valor')).toHaveValue('980,00');
    const data = within(painel).getByLabelText('Data');
    await userEvent.clear(data);
    await userEvent.type(data, '2026-12-10');
    await userEvent.click(within(painel).getByRole('button', { name: 'Agendar pagamento' }));

    await waitFor(() => expect(de('POST /api/v1/transferencias/')).toHaveLength(1));
    expect(de('POST /api/v1/transferencias/')[0]!.corpo).toEqual({
      origem: 'conta-cc',
      destino: 'conta-cartao',
      valor_centavos: 98000,
      data: '2026-12-10',
    });
    expect(
      await screen.findByText(/Pagamento de R\$\s980,00 agendado para 10 dez\./),
    ).toBeInTheDocument();
  });

  it('conta corrente aceita saldo inicial negativo', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta' });
    await userEvent.type(within(painel).getByLabelText('Saldo de hoje'), '-250,10');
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

  it('editar a conta não manda o saldo: ele só muda pelo "Ajustar saldo"', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByText('Itaú'));
    const painel = await screen.findByRole('dialog', { name: 'Editar conta' });
    expect(within(painel).getByLabelText('Saldo atual')).toHaveTextContent(/R\$\s4\.820,35/);
    await userEvent.clear(within(painel).getByLabelText('Nome'));
    await userEvent.type(within(painel).getByLabelText('Nome'), 'Itaú PF');
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(de('PATCH /api/v1/contas/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/contas/:id/')[0]!.corpo).not.toHaveProperty('saldo_centavos');
  });

  it('ajustar saldo: mostra o antes e o depois e grava no "Confirmar ajuste"', async () => {
    const itau = conta({ id: 'conta-cc', nome: 'Itaú', saldo_centavos: 5 });
    const { de } = apiFalsa({
      'GET /api/v1/contas/': () => pagina([itau]),
      'GET /api/v1/dashboard/resumo/': () =>
        resumo({
          posicao: posicao({
            saldo_atual: 5,
            comprometido: { contas_do_mes: 40000, atrasadas: 0, gastos_futuros: 0, faturas: 0 },
          }),
        }),
      'POST /api/v1/contas/:id/ajustar-saldo/': ({ corpo }) => ({
        ...itau,
        ...(corpo as object),
        data_ancora: '2026-11-27',
      }),
    });
    abrir();
    await userEvent.click(await screen.findByText('Itaú'));
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar saldo' }));
    const painel = await screen.findByRole('dialog', { name: 'Ajustar saldo' });
    const confirmar = within(painel).getByRole('button', { name: 'Confirmar ajuste' });
    expect(confirmar).toBeDisabled();
    await userEvent.type(within(painel).getByLabelText('Saldo no app do banco'), '1300');
    const previa = within(painel).getByLabelText('Antes e depois');
    expect(within(previa).getByText('Saldo de Itaú').closest('div')).toHaveTextContent(
      /R\$\s0,05.*R\$\s1\.300,00/,
    );
    await waitFor(() =>
      expect(within(previa).getByText('Disponível').closest('div')).toHaveTextContent(
        /−\sR\$\s399,95.*R\$\s900,00/,
      ),
    );
    await userEvent.click(confirmar);
    await waitFor(() => expect(de('POST /api/v1/contas/:id/ajustar-saldo/')).toHaveLength(1));
    expect(de('POST /api/v1/contas/:id/ajustar-saldo/')[0]!.corpo).toEqual({
      saldo_centavos: 130000,
    });
    expect(await screen.findByText('Saldo de Itaú ajustado.')).toBeInTheDocument();
  });

  it('?ajustar=<id> abre o "Ajustar saldo" direto (atalho do Início)', async () => {
    api();
    renderizarRotas([{ path: '/ajustes/contas', element: <MinhasContas /> }], {
      inicial: '/ajustes/contas?ajustar=conta-cc',
      auth: authFalsa({ estado: 'autenticado' }),
    });
    expect(await screen.findByRole('dialog', { name: 'Ajustar saldo' })).toBeInTheDocument();
  });
});
