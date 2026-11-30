import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, CONTAS, analises } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Analises } from './Analises';

function abrir() {
  return renderizarRotas(
    [
      { path: '/analises', element: <Analises /> },
      { path: '/transacoes', element: <p>transações</p> },
    ],
    { inicial: '/analises', auth: authFalsa({ estado: 'autenticado' }) },
  );
}

function api(dados = analises()) {
  return apiFalsa({
    'GET /api/v1/dashboard/analises/': ({ query }) => ({
      ...dados,
      periodo: query.get('periodo') ?? 'mes',
    }),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'GET /api/v1/contas/': () => pagina(CONTAS),
    'POST /api/v1/recorrencias/': ({ corpo }) => ({ id: 'rec-nova', ...(corpo as object) }),
  });
}

describe('Análises', () => {
  it('mostra a frase do backend com o valor realçado e as categorias com a variação', async () => {
    const { de } = api();
    abrir();
    expect(await screen.findByText('Novembro × outubro')).toBeInTheDocument();
    const realce = screen.getByText('R$ 535 a menos');
    expect(realce).toHaveClass('text-destaque');
    expect(realce.parentElement).toHaveTextContent(
      'Você gastou R$ 535 a menos que em outubro, principalmente em Alimentação.',
    );
    expect(screen.getByText('nov · vs out')).toBeInTheDocument();
    const lista = screen.getByRole('list', { name: 'Gastos por categoria' });
    expect(
      within(lista)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      expect.stringMatching(/^Moradia: R\$\s2\.100,00, 0%/),
      expect.stringMatching(/^Alimentação: R\$\s1\.480,00, −22%/),
      expect.stringMatching(/^Transporte: R\$\s820,00, \+9%/),
    ]);
    expect(within(lista).getByText('−22%')).toHaveClass('text-destaque');
    expect(within(lista).getByText('+9%')).toHaveClass('text-despesa');
    expect(de('GET /api/v1/dashboard/analises/')[0]!.query.get('ate')).toBe('2026-11');
  });

  it('troca o período (6 meses, ano)', async () => {
    const { de } = api();
    abrir();
    await screen.findByText('Novembro × outubro');
    await userEvent.click(screen.getByRole('radio', { name: '6 meses' }));
    await waitFor(() =>
      expect(de('GET /api/v1/dashboard/analises/').at(-1)!.query.get('periodo')).toBe('6meses'),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Ano' }));
    await waitFor(() =>
      expect(de('GET /api/v1/dashboard/analises/').at(-1)!.query.get('periodo')).toBe('ano'),
    );
  });

  it('tocar na categoria abre a evolução de 12 meses em barras', async () => {
    api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /^Alimentação:/ }));
    const painel = await screen.findByRole('dialog', { name: 'Evolução de Alimentação' });
    const grafico = within(painel).getByRole('img', { name: /Gasto mensal em Alimentação/ });
    expect(grafico.querySelectorAll('rect')).toHaveLength(12);
    expect(grafico.getAttribute('aria-label')).toMatch(/Novembro 2026: R\$\s1\.480,00/);
    expect(within(painel).getByText('Outubro 2026')).toBeInTheDocument();
  });

  it('onde mais gasto, maiores gastos e assinaturas com o total mensal', async () => {
    api();
    abrir();
    expect(await screen.findByText('UBER *TRIP')).toBeInTheDocument();
    expect(screen.getByText('14 vezes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Aluguel/ })).toHaveAttribute(
      'href',
      '/transacoes?editar=t-aluguel',
    );
    const assinaturas = screen.getByRole('region', { name: 'Assinaturas detectadas' });
    expect(within(assinaturas).getByText(/R\$\s55,90\/mês/)).toBeInTheDocument();
  });

  it('"Transformar em conta fixa" abre o cadastro já preenchido', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Transformar em conta fixa' }));
    const painel = await screen.findByRole('dialog', { name: 'Nova conta fixa' });
    expect(await within(painel).findByLabelText('Nome')).toHaveValue('NETFLIX.COM');
    expect(within(painel).getByLabelText('Valor previsto')).toHaveValue('55,90');
    expect(within(painel).getByLabelText('Vence todo dia')).toHaveValue('12');
    expect(within(painel).getByRole('button', { name: /Categoria/ })).toHaveTextContent('Moradia');
    await userEvent.click(within(painel).getByRole('button', { name: /^Adicionar/ }));
    await waitFor(() => expect(de('POST /api/v1/recorrencias/')).toHaveLength(1));
    expect(de('POST /api/v1/recorrencias/')[0]!.corpo).toMatchObject({
      tipo: 'conta',
      nome: 'NETFLIX.COM',
      valor_previsto_centavos: 5590,
      dia_do_mes: 12,
      categoria: 'cat-mor',
      conta_padrao: 'conta-cc',
    });
    expect(await screen.findByText(/Conta fixa cadastrada/)).toBeInTheDocument();
  });

  it('sem gastos: frase e cartões vazios', async () => {
    api(
      analises({
        resumo: { texto: 'Nenhum gasto registrado neste período.', destaque: '', sentido: '' },
        categorias: [],
        onde_mais_gasto: [],
        maiores_gastos: [],
        assinaturas: [],
        assinaturas_total_centavos: 0,
      }),
    );
    abrir();
    expect(await screen.findByText('Nenhum gasto registrado neste período.')).toBeInTheDocument();
    expect(screen.getByText('Nenhum gasto neste período.')).toBeInTheDocument();
    expect(screen.queryByText('Assinaturas detectadas')).not.toBeInTheDocument();
  });
});
