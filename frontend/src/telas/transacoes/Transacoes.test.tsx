import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina, RespostaFalsa } from '@/test/apiFalsa';
import { CATEGORIAS, CONTAS, transacao } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Transacoes } from './Transacoes';

const LISTA = [
  transacao({
    id: 't1',
    data: '2026-11-27',
    descricao: 'iFood',
    valor_centavos: 5490,
    categoria: 'cat-mer',
    conta: 'conta-cartao',
  }),
  transacao({
    id: 't2',
    data: '2026-11-27',
    descricao: 'Uber',
    valor_centavos: 2340,
    categoria: 'cat-tra',
  }),
  transacao({ id: 't3', data: '2026-11-26', descricao: 'PAG*JOSEMARIA', valor_centavos: 8500 }),
  transacao({
    id: 't4',
    data: '2026-11-25',
    descricao: 'Transferência',
    valor_centavos: 50000,
    ignorada: true,
  }),
];

function abrir(inicial = '/transacoes') {
  return renderizarRotas([{ path: '/transacoes', element: <Transacoes /> }], {
    inicial,
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(extra: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    'GET /api/v1/contas/': () => pagina(CONTAS),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'GET /api/v1/transacoes/': ({ query }) =>
      query.get('sem_categoria') === 'true' ? { ...pagina([]), count: 1 } : pagina(LISTA),
    ...extra,
  });
}

describe('Transações', () => {
  it('agrupa por dia com o total do dia (sem as ignoradas)', async () => {
    api();
    abrir();
    const hoje = await screen.findByRole('region', { name: 'Hoje, 27 nov' });
    expect(within(hoje).getByText(/−\sR\$\s78,30/)).toBeInTheDocument();
    expect(within(hoje).getByText('iFood')).toBeInTheDocument();
    expect(within(hoje).getByText('Mercado · Nubank')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Ontem, 26 nov' })).toBeInTheDocument();
    const dia25 = screen.getByRole('region', { name: '25 nov' });
    expect(within(dia25).getByText(/^R\$\s0,00$/)).toBeInTheDocument();
    expect(within(dia25).getByText(/ignorada/)).toBeInTheDocument();
  });

  it('busca o mês selecionado e mostra o selo de "sem categoria"', async () => {
    const { de } = api();
    abrir();
    await screen.findByText('iFood');
    expect(de('GET /api/v1/transacoes/')[0]!.query.get('mes')).toBe('2026-11');
    expect(screen.getByRole('button', { name: /Sem categoria/ })).toHaveTextContent('1');
  });

  it('filtro de categoria pela URL (link do dashboard)', async () => {
    const { de } = api();
    abrir('/transacoes?categoria=cat-ali');
    await screen.findByText('iFood');
    const lista = de('GET /api/v1/transacoes/').find(
      (c) => c.query.get('sem_categoria') !== 'true',
    );
    expect(lista!.query.get('categoria')).toBe('cat-ali');
    expect(screen.getByRole('button', { name: 'Alimentação', pressed: true })).toBeInTheDocument();
  });

  it('busca enquanto digita (com atraso)', async () => {
    const { de } = api();
    abrir();
    await screen.findByText('iFood');
    await userEvent.type(screen.getByLabelText('Buscar transações'), 'uber');
    await waitFor(() =>
      expect(de('GET /api/v1/transacoes/').some((c) => c.query.get('busca') === 'uber')).toBe(true),
    );
  });

  it('trocar categoria mostra a sugestão de regra e cria a regra', async () => {
    const { de } = api({
      'PATCH /api/v1/transacoes/:id/': ({ corpo }) =>
        transacao({
          ...LISTA[2]!,
          ...(corpo as object),
          sugestao_regra: {
            campo: 'descricao',
            operador: 'contem',
            valor: 'josemaria',
            categoria: 'cat-ali',
          },
        }),
      'POST /api/v1/regras/': ({ corpo }) => ({ id: 'r1', ...(corpo as object) }),
    });
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Escolher categoria' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Alimentação' }));

    await waitFor(() => expect(de('PATCH /api/v1/transacoes/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/transacoes/:id/')[0]!.corpo).toEqual({ categoria: 'cat-ali' });
    expect(
      await screen.findByText(/Usar "Alimentação" sempre que a descrição contém "josemaria"/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(de('POST /api/v1/regras/')).toHaveLength(1));
    expect(de('POST /api/v1/regras/')[0]!.corpo).toEqual({
      campo: 'descricao',
      operador: 'contem',
      valor: 'josemaria',
      categoria: 'cat-ali',
    });
  });

  it('editar envia só o que mudou; marcar como ignorada', async () => {
    const { de } = api({
      'PATCH /api/v1/transacoes/:id/': ({ corpo }) =>
        transacao({ ...LISTA[1]!, ...(corpo as object) }),
    });
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Uber.*Editar/ }));
    const painel = await screen.findByRole('dialog', { name: 'Editar transação' });
    await userEvent.click(within(painel).getByRole('switch', { name: /Ignorar nas somas/ }));
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(de('PATCH /api/v1/transacoes/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/transacoes/:id/')[0]!.corpo).toEqual({ ignorada: true });
    expect(de('PATCH /api/v1/transacoes/:id/')[0]!.params.id).toBe('t2');
  });

  it('apagar pede confirmação', async () => {
    const { de } = api({ 'DELETE /api/v1/transacoes/:id/': () => undefined });
    abrir('/transacoes?editar=t1');
    const painel = await screen.findByRole('dialog', { name: 'Editar transação' });
    await userEvent.click(await within(painel).findByRole('button', { name: 'Apagar transação' }));
    expect(de('DELETE /api/v1/transacoes/:id/')).toHaveLength(0);
    await userEvent.click(
      within(painel).getByRole('button', { name: 'Toque de novo para apagar' }),
    );
    await waitFor(() => expect(de('DELETE /api/v1/transacoes/:id/')).toHaveLength(1));
  });

  it('mostra o erro de validação da API ao salvar', async () => {
    api({
      'PATCH /api/v1/transacoes/:id/': () =>
        new RespostaFalsa(400, { categoria: ['Uma saída não pode ter categoria de receita.'] }),
    });
    abrir('/transacoes?editar=t2');
    const painel = await screen.findByRole('dialog', { name: 'Editar transação' });
    await userEvent.clear(await within(painel).findByLabelText('Descrição'));
    await userEvent.type(within(painel).getByLabelText('Descrição'), 'Táxi');
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));
    expect(await within(painel).findByRole('alert')).toHaveTextContent(
      'Uma saída não pode ter categoria de receita.',
    );
  });

  it('mês vazio sugere lançar', async () => {
    apiFalsa({
      'GET /api/v1/contas/': () => pagina(CONTAS),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
      'GET /api/v1/transacoes/': () => pagina([]),
    });
    abrir();
    expect(await screen.findByText('Nada em novembro 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Novo lançamento' })).toHaveAttribute(
      'href',
      '/lancamento',
    );
  });

  it('transação com data futura aparece com o selo "agendada"', async () => {
    api({
      'GET /api/v1/transacoes/': ({ query }) =>
        query.get('sem_categoria') === 'true'
          ? { ...pagina([]), count: 0 }
          : pagina([
              transacao({
                id: 'ag',
                data: '2026-11-30',
                descricao: 'Aluguel de dezembro',
                categoria: 'cat-mor',
                agendada: true,
              }),
            ]),
    });
    abrir();
    expect(
      await screen.findByRole('button', { name: /Aluguel de dezembro.*agendada\. Editar/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('agendada')).toBeInTheDocument();
  });

  it('perna de transferência: sem tipo, categoria e "ignorar"; valor e data valem para as duas', async () => {
    const pagamento = transacao({
      id: 'pg',
      data: '2026-11-27',
      descricao: 'Pagamento da fatura Nubank',
      valor_centavos: 145000,
      ignorada: true,
      categoria_definida_manualmente: true,
      transferencia: 'grupo-1',
      transferencia_conta: 'conta-cartao',
    });
    const { de } = api({
      'GET /api/v1/transacoes/': ({ query }) =>
        query.get('sem_categoria') === 'true' ? { ...pagina([]), count: 0 } : pagina([pagamento]),
      'PATCH /api/v1/transacoes/:id/': ({ corpo }) => ({ ...pagamento, ...(corpo as object) }),
    });
    abrir();
    expect(await screen.findByText('Itaú · transferência')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Pagamento da fatura Nubank/ }));
    const painel = await screen.findByRole('dialog');
    expect(within(painel).getByText(/Transferência para Nubank/)).toBeInTheDocument();
    expect(within(painel).queryByRole('radiogroup', { name: 'Tipo' })).not.toBeInTheDocument();
    expect(within(painel).queryByText('Ignorar nas somas')).not.toBeInTheDocument();
    expect(
      within(painel).getByRole('button', { name: 'Apagar a transferência' }),
    ).toBeInTheDocument();
    const valor = within(painel).getByLabelText('Valor');
    await userEvent.clear(valor);
    await userEvent.type(valor, '1200');
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(de('PATCH /api/v1/transacoes/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/transacoes/:id/')[0]!.corpo).toEqual({ valor_centavos: 120000 });
  });
});
