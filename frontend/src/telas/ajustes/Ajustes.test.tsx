import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiFalsa } from '@/test/apiFalsa';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Ajustes } from './Ajustes';

function abrir(sair = vi.fn(async () => undefined)) {
  renderizarRotas([{ path: '/ajustes', element: <Ajustes /> }], {
    inicial: '/ajustes',
    auth: authFalsa({ estado: 'autenticado', sair }),
  });
  return sair;
}

function csv(nome = 'transacoes_2026-11.csv') {
  return new Response('﻿Data;Descrição\r\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nome}"`,
    },
  });
}

describe('Ajustes', () => {
  it('mostra as seções, sem nada da Pluggy, e o Sair no fim', async () => {
    apiFalsa({ 'GET /api/v1/me/': () => ({ id: 'u', email: 'ana@exemplo.com', nome: 'Ana' }) });
    const sair = abrir();
    const lista = screen.getByRole('list', { name: 'Ajustes' });
    const links = within(lista).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/ajustes/contas',
      '/ajustes/categorias',
      '/ajustes/regras',
      '/ajustes/orcamentos',
    ]);
    expect(within(lista).getByRole('button', { name: /Exportar CSV/ })).toBeInTheDocument();
    expect(screen.queryByText(/banco|pluggy|conex/i)).not.toBeInTheDocument();
    expect(await screen.findByText('Conectado como ana@exemplo.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(sair).toHaveBeenCalled();
  });

  it('exporta o mês: gera no backend e compartilha pelo iPhone', async () => {
    const { de } = apiFalsa({
      'GET /api/v1/me/': () => ({ id: 'u', email: 'a@b.c', nome: '' }),
      'GET /api/v1/transacoes/exportar/': () => csv(),
    });
    const share = vi.fn(async () => undefined);
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator) as Navigator, {
        canShare: () => true,
        share,
      }),
    );
    abrir();
    await userEvent.click(screen.getByRole('button', { name: /Exportar CSV/ }));
    const painel = await screen.findByRole('dialog', { name: 'Exportar CSV' });
    expect(within(painel).getByLabelText('Mês')).toHaveValue('2026-11');
    await userEvent.click(within(painel).getByRole('button', { name: 'Gerar arquivo' }));

    await waitFor(() => expect(de('GET /api/v1/transacoes/exportar/')).toHaveLength(1));
    expect(de('GET /api/v1/transacoes/exportar/')[0]!.query.get('mes')).toBe('2026-11');
    expect(await within(painel).findByText('transacoes_2026-11.csv')).toBeInTheDocument();
    await userEvent.click(within(painel).getByRole('button', { name: 'Compartilhar arquivo' }));
    expect(share).toHaveBeenCalledTimes(1);
    const [{ files }] = share.mock.calls[0] as unknown as [{ files: File[] }];
    expect(files[0]?.name).toBe('transacoes_2026-11.csv');
  });

  it('exporta um intervalo e baixa quando não dá para compartilhar', async () => {
    const { de } = apiFalsa({
      'GET /api/v1/me/': () => ({ id: 'u', email: 'a@b.c', nome: '' }),
      'GET /api/v1/transacoes/exportar/': () => csv('transacoes_2026-11-01_a_2026-11-27.csv'),
    });
    const criarUrl = vi.fn(() => 'blob:falso');
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: criarUrl, revokeObjectURL: vi.fn() }),
    );
    const clique = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    abrir();
    await userEvent.click(screen.getByRole('button', { name: /Exportar CSV/ }));
    const painel = await screen.findByRole('dialog', { name: 'Exportar CSV' });
    await userEvent.click(within(painel).getByRole('radio', { name: 'Intervalo' }));
    expect(within(painel).getByLabelText('De')).toHaveValue('2026-11-01');
    expect(within(painel).getByLabelText('Até')).toHaveValue('2026-11-27');
    await userEvent.click(within(painel).getByRole('button', { name: 'Gerar arquivo' }));
    await userEvent.click(await within(painel).findByRole('button', { name: 'Baixar arquivo' }));

    const query = de('GET /api/v1/transacoes/exportar/')[0]!.query;
    expect([query.get('inicio'), query.get('fim')]).toEqual(['2026-11-01', '2026-11-27']);
    expect(criarUrl).toHaveBeenCalled();
    expect(clique).toHaveBeenCalled();
  });

  it('mostra o erro do backend', async () => {
    apiFalsa({
      'GET /api/v1/me/': () => ({ id: 'u', email: 'a@b.c', nome: '' }),
      'GET /api/v1/transacoes/exportar/': () =>
        new Response(JSON.stringify({ fim: ['O período pode ter no máximo 5 anos.'] }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    abrir();
    await userEvent.click(screen.getByRole('button', { name: /Exportar CSV/ }));
    const painel = await screen.findByRole('dialog', { name: 'Exportar CSV' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Gerar arquivo' }));
    expect(await within(painel).findByRole('alert')).toHaveTextContent(
      'O período pode ter no máximo 5 anos.',
    );
  });
});
