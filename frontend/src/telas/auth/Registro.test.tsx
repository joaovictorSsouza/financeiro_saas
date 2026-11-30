import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ErroApi } from '@/api/erros';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Registro } from './Registro';

describe('Registro por convite', () => {
  it('preenche o código a partir do link (?codigo=)', () => {
    renderizarRotas([{ path: '/registro', element: <Registro /> }], {
      inicial: '/registro?codigo=ABC123',
    });
    expect(screen.getByLabelText('Código do convite')).toHaveValue('ABC123');
  });

  it('envia os dados e mostra o erro de convite inválido no campo', async () => {
    const auth = authFalsa({
      registrar: vi.fn(async () => {
        throw new ErroApi(400, { codigo: ['Convite inválido, expirado ou já utilizado.'] });
      }),
    });
    renderizarRotas([{ path: '/registro', element: <Registro /> }], {
      inicial: '/registro',
      auth,
    });

    await userEvent.type(screen.getByLabelText('Código do convite'), 'XYZ');
    await userEvent.type(screen.getByLabelText('E-mail'), 'nova@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'uma-senha-boa');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() =>
      expect(auth.registrar).toHaveBeenCalledWith({
        codigo: 'XYZ',
        nome: '',
        email: 'nova@exemplo.com',
        senha: 'uma-senha-boa',
      }),
    );
    expect(
      await screen.findByText('Convite inválido, expirado ou já utilizado.'),
    ).toBeInTheDocument();
  });
});
