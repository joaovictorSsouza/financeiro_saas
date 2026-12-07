import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, CONTAS, conta, transacao } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Lancamento } from './Lancamento';

function abrir(inicial = '/lancamento') {
  return renderizarRotas(
    [
      { path: '/', element: <p>início</p> },
      { path: '/lancamento', element: <Lancamento /> },
    ],
    { inicial, auth: authFalsa({ estado: 'autenticado' }) },
  );
}

function api() {
  return apiFalsa({
    'GET /api/v1/contas/': () => pagina(CONTAS),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'POST /api/v1/transacoes/': ({ corpo }) => transacao({ id: 'nova', ...(corpo as object) }),
    'DELETE /api/v1/transacoes/:id/': () => undefined,
  });
}

describe('Lançamento rápido', () => {
  it('avisa discretamente quando o gasto faz a categoria passar do orçamento', async () => {
    apiFalsa({
      'GET /api/v1/contas/': () => pagina(CONTAS),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
      'POST /api/v1/transacoes/': ({ corpo }) =>
        transacao({
          id: 'nova',
          ...(corpo as object),
          alerta_orcamento: {
            categoria: 'cat-ali',
            nome: 'Alimentação',
            percentual: 85.2,
            faixa: 'alerta',
          },
        }),
    });
    abrir();
    await userEvent.type(await screen.findByLabelText('Valor'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Alimentação' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }));
    const aviso = await screen.findByRole('status');
    expect(aviso).toHaveTextContent(/Gasto de R\$\s100,00 salvo/);
    expect(aviso).toHaveTextContent('Alimentação chegou a 85% do orçamento do mês.');
    expect(aviso).toHaveTextContent('Desfazer');
  });

  it('salva um gasto em 2 toques depois do valor, com data de hoje e a conta padrão', async () => {
    const { de } = api();
    abrir();

    const valor = await screen.findByLabelText('Valor');
    expect(valor).toHaveFocus();
    await userEvent.type(valor, '32,50');
    await userEvent.click(screen.getByRole('button', { name: 'Alimentação' })); // toque 1
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' })); // toque 2

    await waitFor(() => expect(de('POST /api/v1/transacoes/')).toHaveLength(1));
    expect(de('POST /api/v1/transacoes/')[0]!.corpo).toEqual({
      tipo: 'saida',
      valor_centavos: 3250,
      categoria: 'cat-ali',
      conta: 'conta-cc', // a primeira que não é cartão
      data: '2026-11-27',
      descricao: 'Alimentação', // sem descrição, usa o nome da categoria
    });
    expect(await screen.findByText('início')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Gasto de R\$\s32,50 salvo/);
    expect(localStorage.getItem('financeiro.ultima-conta')).toBe('conta-cc');
  });

  it('com data futura, avisa que ficou agendado (entra no saldo no dia)', async () => {
    apiFalsa({
      'GET /api/v1/contas/': () => pagina(CONTAS),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
      'POST /api/v1/transacoes/': ({ corpo }) =>
        transacao({ id: 'nova', ...(corpo as object), agendada: true }),
    });
    abrir();
    await userEvent.type(await screen.findByLabelText('Valor'), '500');
    const data = screen.getByLabelText('Data');
    await userEvent.clear(data);
    await userEvent.type(data, '2026-12-05');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Gasto de R\$\s500,00 agendado para 5 dez: entra no saldo nesse dia\./,
    );
  });

  it('"Desfazer" apaga o lançamento recém-criado', async () => {
    const { de } = api();
    abrir();
    await userEvent.type(await screen.findByLabelText('Valor'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(de('DELETE /api/v1/transacoes/:id/')).toHaveLength(1));
    expect(de('DELETE /api/v1/transacoes/:id/')[0]!.params.id).toBe('nova');
  });

  it('não deixa salvar sem valor', async () => {
    api();
    abrir();
    await screen.findByLabelText('Valor');
    expect(screen.getByRole('button', { name: 'Salvar gasto' })).toBeDisabled();
  });

  it('receita mostra as categorias de receita e salva como entrada', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('radio', { name: 'Receita' }));
    expect(screen.queryByRole('button', { name: 'Alimentação' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Valor'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Salário' }));
    await userEvent.type(screen.getByLabelText('Descrição'), 'Salário de novembro');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    await waitFor(() => expect(de('POST /api/v1/transacoes/')).toHaveLength(1));
    expect(de('POST /api/v1/transacoes/')[0]!.corpo).toMatchObject({
      tipo: 'entrada',
      valor_centavos: 850000,
      categoria: 'cat-sal',
      descricao: 'Salário de novembro',
    });
  });

  it('usa a última conta usada', async () => {
    localStorage.setItem('financeiro.ultima-conta', 'conta-cartao');
    api();
    abrir();
    expect(await screen.findByLabelText('Pago com')).toHaveValue('conta-cartao');
  });

  it('"Mais" abre todas as categorias, inclusive subcategorias', async () => {
    const { de } = api();
    abrir();
    await userEvent.type(await screen.findByLabelText('Valor'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Mais' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mercado' }));
    // A subcategoria escolhida aparece na grade, selecionada.
    expect(screen.getByRole('button', { name: 'Mercado', pressed: true })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }));
    await waitFor(() =>
      expect(de('POST /api/v1/transacoes/')[0]?.corpo).toMatchObject({ categoria: 'cat-mer' }),
    );
  });

  it('avisa quando a data é anterior ao último ajuste de saldo, e salva mesmo assim', async () => {
    const { de } = apiFalsa({
      'GET /api/v1/contas/': () =>
        pagina([conta({ id: 'conta-cc', nome: 'Itaú', data_ancora: '2026-11-27' })]),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
      'POST /api/v1/transacoes/': ({ corpo }) => transacao({ id: 'nova', ...(corpo as object) }),
    });
    abrir();
    await userEvent.type(await screen.findByLabelText('Valor'), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Alimentação' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    const data = screen.getByLabelText('Data');
    await userEvent.clear(data);
    await userEvent.type(data, '2026-11-20');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Este lançamento é anterior ao último ajuste de saldo e não altera o saldo atual.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }));
    await waitFor(() => expect(de('POST /api/v1/transacoes/')).toHaveLength(1));
    expect(de('POST /api/v1/transacoes/')[0]!.corpo).toMatchObject({ data: '2026-11-20' });
  });
});
