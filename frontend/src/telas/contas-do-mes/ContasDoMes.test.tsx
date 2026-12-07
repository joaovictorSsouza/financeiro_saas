import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { simularDialogoNativo } from '@/test/dialogo';
import { categoria, CATEGORIAS, CONTAS, ocorrencia, recorrencia, transacao } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { ContasDoMes } from './ContasDoMes';

const OCORRENCIAS = [
  ocorrencia({
    id: 'o-int',
    nome: 'Internet',
    valor_centavos: 12000,
    vencimento: '2026-11-28',
    recorrencia: 'rec-int',
  }),
  ocorrencia({
    id: 'o-luz',
    nome: 'Conta de luz',
    valor_centavos: 18000,
    vencimento: '2026-11-30',
  }),
  ocorrencia({
    id: 'o-agua',
    nome: 'Água',
    valor_centavos: 9000,
    vencimento: '2026-11-20',
    status: 'atrasada',
  }),
  ocorrencia({
    id: 'o-alu',
    nome: 'Aluguel',
    valor_centavos: 180000,
    vencimento: '2026-11-05',
    status: 'paga',
    paga_em: '2026-11-05',
    transacao: 't-alu',
  }),
  ocorrencia({
    id: 'o-sal',
    nome: 'Salário',
    tipo: 'receita',
    categoria: 'cat-sal',
    valor_centavos: 850000,
    vencimento: '2026-11-05',
    status: 'paga',
    paga_em: '2026-11-05',
  }),
];

const RECORRENCIAS = [
  recorrencia({
    id: 'rec-int',
    nome: 'Internet',
    valor_previsto_centavos: 12000,
    dia_do_mes: 28,
    conta_padrao: 'conta-cc',
  }),
];

function abrir() {
  return renderizarRotas([{ path: '/contas', element: <ContasDoMes /> }], {
    inicial: '/contas',
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(extra: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    'GET /api/v1/ocorrencias/': () => pagina(OCORRENCIAS),
    'GET /api/v1/recorrencias/': () => pagina(RECORRENCIAS),
    'GET /api/v1/contas/': () => pagina(CONTAS),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    ...extra,
  });
}

describe('Contas do mês', () => {
  it('resume o mês: a pagar, total, % pago e receitas', async () => {
    const { de } = api();
    abrir();
    expect(await screen.findByText('Novembro · 4 contas')).toBeInTheDocument();
    expect(de('GET /api/v1/ocorrencias/')[0]!.query.get('mes')).toBe('2026-11');
    expect(screen.getByText('82% pago')).toBeInTheDocument();
    expect(screen.getByText(/de R\$\s2\.190,00/)).toBeInTheDocument();
    expect(screen.getByText('Receitas do mês')).toBeInTheDocument();
    expect(screen.getByText('recebido 05/11')).toBeInTheDocument();
  });

  it('receita atrasada não aparece como urgente', async () => {
    apiFalsa({
      'GET /api/v1/ocorrencias/': () =>
        pagina([
          ocorrencia({
            id: 'o-sal',
            nome: 'Salário',
            tipo: 'receita',
            vencimento: '2026-11-05',
            status: 'atrasada',
          }),
        ]),
      'GET /api/v1/recorrencias/': () => pagina([]),
      'GET /api/v1/contas/': () => pagina(CONTAS),
    });
    abrir();
    expect(await screen.findByText('previsto 05/11')).toBeInTheDocument();
    expect(screen.queryByText(/venceu/)).not.toBeInTheDocument();
  });

  it('lista a pagar com atrasadas primeiro e destaque no que vence', async () => {
    api();
    abrir();
    await screen.findByText('Novembro · 4 contas');
    expect(screen.getByRole('radio', { name: 'A pagar (3)' })).toBeChecked();
    const nomes = screen
      .getAllByRole('button', { name: /^Marcar .* como paga$/ })
      .map((b) => b.getAttribute('aria-label'));
    expect(nomes).toEqual([
      'Marcar Água como paga',
      'Marcar Internet como paga',
      'Marcar Conta de luz como paga',
    ]);
    expect(screen.getByText('vence amanhã, 28/11')).toHaveClass('text-despesa');
    expect(screen.getByText('venceu há 7 dias, 20/11')).toHaveClass('text-despesa');
    expect(screen.getByText('vence 30/11')).toHaveClass('text-secundario');

    await userEvent.click(screen.getByRole('radio', { name: 'Pagas (1)' }));
    expect(screen.getByText('pago 05/11 · encontrado no extrato')).toBeInTheDocument();
  });

  it('marcar como paga lança o pagamento na conta padrão e vincula à conta do mês', async () => {
    const { de } = api({
      'POST /api/v1/transacoes/': ({ corpo }) => transacao({ id: 't-novo', ...(corpo as object) }),
      'POST /api/v1/ocorrencias/:id/marcar-paga/': () => ({ ...OCORRENCIAS[0]!, status: 'paga' }),
    });
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar Internet como paga' }));
    const painel = await screen.findByRole('dialog', { name: 'Marcar como paga' });
    expect(within(painel).getByLabelText('Pago com')).toHaveValue('conta-cc');
    await userEvent.click(within(painel).getByRole('button', { name: 'Marcar como paga' }));

    await waitFor(() => expect(de('POST /api/v1/ocorrencias/:id/marcar-paga/')).toHaveLength(1));
    expect(de('POST /api/v1/transacoes/')[0]!.corpo).toEqual({
      tipo: 'saida',
      valor_centavos: 12000,
      categoria: 'cat-mor',
      conta: 'conta-cc',
      data: '2026-11-27',
      descricao: 'Internet',
    });
    const marcar = de('POST /api/v1/ocorrencias/:id/marcar-paga/')[0]!;
    expect(marcar.params.id).toBe('o-int');
    expect(marcar.corpo).toEqual({ paga_em: '2026-11-27', transacao: 't-novo' });
  });

  it('dá para só marcar, sem lançar (pagamento já lançado)', async () => {
    const { de } = api({
      'POST /api/v1/ocorrencias/:id/marcar-paga/': () => ({ ...OCORRENCIAS[1]!, status: 'paga' }),
    });
    abrir();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Marcar Conta de luz como paga' }),
    );
    const painel = await screen.findByRole('dialog', { name: 'Marcar como paga' });
    expect(within(painel).queryByRole('note')).not.toBeInTheDocument();
    await userEvent.click(within(painel).getByRole('switch', { name: /Lançar o pagamento/ }));
    expect(within(painel).getByRole('note')).toHaveTextContent(
      'Marcar como paga sem lançar o pagamento não muda o seu saldo.',
    );
    await userEvent.click(within(painel).getByRole('button', { name: 'Marcar como paga' }));
    await waitFor(() => expect(de('POST /api/v1/ocorrencias/:id/marcar-paga/')).toHaveLength(1));
    expect(de('POST /api/v1/ocorrencias/:id/marcar-paga/')[0]!.corpo).toEqual({
      paga_em: '2026-11-27',
      transacao: null,
    });
  });

  it('desmarcar oferece apagar o lançamento vinculado (desmarca antes de apagar)', async () => {
    const { chamadas } = api({
      'POST /api/v1/ocorrencias/:id/desmarcar/': () => ({ ...OCORRENCIAS[3]!, status: 'prevista' }),
      'DELETE /api/v1/transacoes/:id/': () => undefined,
    });
    abrir();
    await screen.findByText('Novembro · 4 contas');
    await userEvent.click(screen.getByRole('radio', { name: 'Pagas (1)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Desmarcar Aluguel' }));
    const painel = await screen.findByRole('dialog', { name: 'Desmarcar' });
    await userEvent.click(
      within(painel).getByRole('button', { name: 'Desmarcar e apagar o lançamento' }),
    );
    await waitFor(() => expect(chamadas.some((c) => c.metodo === 'DELETE')).toBe(true));
    const ordem = chamadas.filter((c) => c.metodo !== 'GET').map((c) => `${c.metodo} ${c.caminho}`);
    expect(ordem).toEqual([
      'POST /api/v1/ocorrencias/o-alu/desmarcar/',
      'DELETE /api/v1/transacoes/t-alu/',
    ]);
  });

  it('mês sem contas fixas convida a cadastrar', async () => {
    apiFalsa({
      'GET /api/v1/ocorrencias/': () => pagina([]),
      'GET /api/v1/recorrencias/': () => pagina([]),
      'GET /api/v1/contas/': () => pagina(CONTAS),
    });
    abrir();
    expect(await screen.findByText('Nenhuma conta fixa neste mês')).toBeInTheDocument();
  });

  it('conta quitada por um lançamento agendado aparece como agendada (já conta como paga)', async () => {
    apiFalsa({
      'GET /api/v1/ocorrencias/': () =>
        pagina([
          ocorrencia({
            id: 'o-ag',
            nome: 'Condomínio',
            valor_centavos: 50000,
            vencimento: '2026-11-30',
            status: 'agendada',
            paga_em: '2026-11-29',
            transacao: 't-ag',
          }),
        ]),
      'GET /api/v1/recorrencias/': () => pagina([]),
      'GET /api/v1/contas/': () => pagina(CONTAS),
      'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    });
    renderizarRotas([{ path: '/contas', element: <ContasDoMes /> }], {
      inicial: '/contas',
      auth: authFalsa({ estado: 'autenticado' }),
    });
    expect(await screen.findByText('100% pago')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Pagas/ }));
    expect(await screen.findByText(/agendado 29\/11/)).toBeInTheDocument();
  });

  describe('cadastro pelo "+" (seletor de categoria dentro do painel)', () => {
    const COM_OUTRAS = [
      ...CATEGORIAS,
      categoria({ id: 'cat-out', nome: 'Outras receitas', tipo: 'receita' }),
    ];

    async function abrirCadastro(tipo: 'Receita' | 'Conta a pagar') {
      const eventos = simularDialogoNativo();
      const chamadas = api({
        'GET /api/v1/categorias/': () => pagina(COM_OUTRAS),
        'POST /api/v1/recorrencias/': ({ corpo }) =>
          recorrencia({ id: 'nova', nome: 'x', ...(corpo as object) }),
      });
      abrir();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Nova conta ou receita fixa' }),
      );
      const painel = screen.getByRole('dialog', { name: 'Nova conta ou receita fixa' });
      await userEvent.click(await within(painel).findByRole('radio', { name: tipo }));
      await userEvent.click(within(painel).getByRole('button', { name: /Categoria/ }));
      const seletor = screen.getByRole('dialog', { name: 'Categoria' });
      return { painel, seletor, eventos, ...chamadas };
    }

    it('escolher a categoria da receita fixa não fecha o formulário', async () => {
      const { painel, seletor, eventos, de } = await abrirCadastro('Receita');
      await userEvent.type(within(painel).getByLabelText('Nome'), 'Salário');
      await userEvent.click(within(seletor).getByRole('button', { name: 'Salário' }));
      await act(() => Promise.all(eventos)); // o "close" do seletor chega depois

      expect(painel).toHaveAttribute('open');
      expect(within(painel).getByLabelText('Nome')).toHaveValue('Salário');
      const linhaCategoria = within(painel).getByRole('button', { name: /Categoria/ });
      expect(linhaCategoria).toHaveTextContent('Salário');

      await userEvent.type(within(painel).getByLabelText('Valor previsto'), '8500');
      await userEvent.type(within(painel).getByLabelText('Cai todo dia'), '5');
      await userEvent.click(within(painel).getByRole('button', { name: 'Adicionar receita fixa' }));
      await waitFor(() => expect(de('POST /api/v1/recorrencias/')).toHaveLength(1));
      expect(de('POST /api/v1/recorrencias/')[0]!.corpo).toMatchObject({
        tipo: 'receita',
        categoria: 'cat-sal',
      });
    });

    it('receita fixa só oferece categorias de receita', async () => {
      const { seletor } = await abrirCadastro('Receita');
      const nomes = within(seletor)
        .getAllByRole('button', { pressed: false })
        .map((b) => b.textContent);
      expect(nomes).toEqual(['Salário', 'Outras receitas']);
    });

    it('conta fixa só oferece categorias de gasto', async () => {
      const { seletor } = await abrirCadastro('Conta a pagar');
      const nomes = within(seletor)
        .getAllByRole('button', { pressed: false })
        .map((b) => b.textContent);
      expect(nomes).toEqual(['Alimentação', 'Mercado', 'Transporte', 'Moradia']);
    });
  });
});
