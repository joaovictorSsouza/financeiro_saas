import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, orcamentoDoMes } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Orcamentos } from './Orcamentos';

const ORCAMENTOS = [
  orcamentoDoMes({
    orcamento: 'o-ali',
    categoria: 'cat-ali',
    nome: 'Alimentação',
    gasto_centavos: 70000,
    previsto_centavos: 40000,
    restante_centavos: 30000,
    percentual: 70,
    percentual_com_previsto: 110,
    pode_estourar: true,
  }),
  orcamentoDoMes({
    orcamento: 'o-tra',
    categoria: 'cat-tra',
    nome: 'Transporte',
    gasto_centavos: 85000,
    restante_centavos: 15000,
    percentual: 85,
    percentual_com_previsto: 85,
    faixa: 'alerta',
  }),
];

function abrir() {
  return renderizarRotas([{ path: '/ajustes/orcamentos', element: <Orcamentos /> }], {
    inicial: '/ajustes/orcamentos',
    auth: authFalsa({ estado: 'autenticado' }),
  });
}

function api(orcamentos = ORCAMENTOS) {
  return apiFalsa({
    'GET /api/v1/dashboard/orcamentos/': () => orcamentos,
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'POST /api/v1/orcamentos/': ({ corpo }) => ({
      id: 'novo',
      criado_em: '',
      atualizado_em: '',
      ...(corpo as object),
      meses_repetidos: 11,
    }),
    'PATCH /api/v1/orcamentos/:id/': ({ corpo }) => ({
      id: 'o-ali',
      criado_em: '',
      atualizado_em: '',
      categoria: 'cat-ali',
      mes_referencia: '2026-11-01',
      limite_centavos: 100000,
      ...(corpo as object),
      meses_repetidos: 0,
    }),
    'DELETE /api/v1/orcamentos/:id/': () => undefined,
  });
}

describe('Orçamentos', () => {
  it('mostra o realizado, o previsto claro e "pode estourar" no mês selecionado', async () => {
    const { de } = api();
    abrir();
    const barra = await screen.findByRole('progressbar', { name: 'Orçamento de Alimentação' });
    expect(barra).toHaveAttribute('aria-valuetext', '70%, 110% com o previsto');
    expect(screen.getByText('pode estourar')).toBeInTheDocument();
    expect(de('GET /api/v1/dashboard/orcamentos/')[0]!.query.get('mes')).toBe('2026-11');
    // Total: R$ 1.550 gastos de R$ 2.000, + R$ 400 previsto.
    expect(screen.getByText(/R\$\s1\.550,00/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s400,00/)).toBeInTheDocument();
  });

  it('cria um orçamento repetindo nos próximos meses (as orçadas não aparecem)', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Novo orçamento' }));
    const painel = await screen.findByRole('dialog', { name: 'Novo orçamento' });
    expect(within(painel).getByRole('switch', { name: /Repetir/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(painel).getByRole('button', { name: /Categoria/ }));
    const seletor = await screen.findByRole('dialog', { name: 'Categoria do orçamento' });
    expect(within(seletor).queryByRole('button', { name: 'Transporte' })).not.toBeInTheDocument();
    await userEvent.click(within(seletor).getByRole('button', { name: 'Moradia' }));
    await userEvent.type(within(painel).getByLabelText('Limite no mês'), '2100');
    await userEvent.click(within(painel).getByRole('button', { name: 'Criar orçamento' }));

    await waitFor(() => expect(de('POST /api/v1/orcamentos/')).toHaveLength(1));
    expect(de('POST /api/v1/orcamentos/')[0]!.corpo).toEqual({
      categoria: 'cat-mor',
      mes_referencia: '2026-11-01',
      limite_centavos: 210000,
      repetir: true,
    });
    expect(await screen.findByText('Orçamento criado e repetido em 11 meses.')).toBeInTheDocument();
  });

  it('edita o limite só deste mês e apaga', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: /Alimentação/ }));
    const painel = await screen.findByRole('dialog', { name: 'Editar orçamento' });
    expect(within(painel).getByRole('switch', { name: /Repetir/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    const limite = within(painel).getByLabelText('Limite no mês');
    await userEvent.clear(limite);
    await userEvent.type(limite, '1200');
    await userEvent.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(de('PATCH /api/v1/orcamentos/:id/')).toHaveLength(1));
    expect(de('PATCH /api/v1/orcamentos/:id/')[0]!.corpo).toEqual({
      limite_centavos: 120000,
      repetir: false,
    });
    expect(await screen.findByText('Orçamento salvo.')).toBeInTheDocument();
  });

  it('sem orçamentos no mês, oferece criar', async () => {
    api([]);
    abrir();
    expect(await screen.findByText('Nenhum orçamento neste mês')).toBeInTheDocument();
  });
});
