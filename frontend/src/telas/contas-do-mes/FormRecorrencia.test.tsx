import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa, pagina, RespostaFalsa } from '@/test/apiFalsa';
import { CATEGORIAS, CONTAS, recorrencia } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { FormRecorrencia, type PredefinicaoRecorrencia } from './FormRecorrencia';

function abrir(
  props: {
    predefinicao?: PredefinicaoRecorrencia;
    recorrencia?: ReturnType<typeof recorrencia>;
  } = {},
) {
  const aoConcluir = vi.fn();
  renderizarRotas(
    [{ path: '/', element: <FormRecorrencia {...props} aoConcluir={aoConcluir} /> }],
    {
      auth: authFalsa({ estado: 'autenticado' }),
    },
  );
  return aoConcluir;
}

function api(extra: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    'GET /api/v1/contas/': () => pagina(CONTAS),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
    'POST /api/v1/recorrencias/': ({ corpo }) =>
      recorrencia({ id: 'nova', nome: 'x', ...(corpo as object) }),
    'PATCH /api/v1/recorrencias/:id/': ({ corpo }) =>
      recorrencia({ id: 'r1', nome: 'x', ...(corpo as object) }),
    ...extra,
  });
}

describe('FormRecorrencia', () => {
  it('cadastra o salário a partir do atalho, com a categoria já escolhida', async () => {
    const { de } = api();
    const aoConcluir = abrir({
      predefinicao: { tipo: 'receita', nome: 'Salário', categoria: 'Salário' },
    });
    expect(await screen.findByLabelText('Nome')).toHaveValue('Salário');
    expect(screen.getByRole('radio', { name: 'Receita' })).toBeChecked();
    await userEvent.type(screen.getByLabelText('Valor previsto'), '8500');
    await userEvent.type(screen.getByLabelText('Cai todo dia'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar receita fixa' }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalledWith(expect.anything(), 'criada'));
    expect(de('POST /api/v1/recorrencias/')[0]!.corpo).toEqual({
      tipo: 'receita',
      nome: 'Salário',
      valor_previsto_centavos: 850000,
      dia_do_mes: 5,
      categoria: 'cat-sal',
      conta_padrao: null,
      inicio: '2026-11-01',
      fim: null,
      total_parcelas: null,
    });
  });

  it('valida os campos antes de enviar', async () => {
    const { de } = api();
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar conta fixa' }));
    expect(screen.getByText('Dê um nome.')).toBeInTheDocument();
    expect(screen.getByText('Informe o valor previsto.')).toBeInTheDocument();
    expect(screen.getByText('Use um dia de 1 a 31.')).toBeInTheDocument();
    expect(screen.getByText('Escolha a categoria.')).toBeInTheDocument();
    expect(de('POST /api/v1/recorrencias/')).toHaveLength(0);
  });

  it('trocar para receita limpa a categoria de gasto', async () => {
    api();
    abrir({ predefinicao: { tipo: 'conta', nome: 'Aluguel', categoria: 'Moradia' } });
    expect(await screen.findByText('Moradia')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Receita' }));
    expect(screen.queryByText('Moradia')).not.toBeInTheDocument();
  });

  it('mostra o erro de campo da API', async () => {
    api({
      'POST /api/v1/recorrencias/': () =>
        new RespostaFalsa(400, { fim: ['O fim deve ser depois do início.'] }),
    });
    abrir({ predefinicao: { tipo: 'conta', nome: 'Aluguel', categoria: 'Moradia' } });
    await userEvent.type(await screen.findByLabelText('Valor previsto'), '1800');
    await userEvent.type(screen.getByLabelText('Vence todo dia'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar conta fixa' }));
    expect(await screen.findByText('O fim deve ser depois do início.')).toBeInTheDocument();
  });

  it('desativar uma recorrência', async () => {
    const { de } = api();
    const aoConcluir = abrir({ recorrencia: recorrencia({ id: 'r1', nome: 'Academia' }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(aoConcluir).toHaveBeenCalledWith(expect.anything(), 'desativada'));
    expect(de('PATCH /api/v1/recorrencias/:id/')[0]!.corpo).toEqual({ ativa: false });
  });
});
