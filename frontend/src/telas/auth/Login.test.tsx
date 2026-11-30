import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ErroApi } from '@/api/erros';
import { RotaProtegida, RotaPublica } from '@/auth/Rotas';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Login } from './Login';

function rotas() {
  return [
    { element: <RotaPublica />, children: [{ path: '/login', element: <Login /> }] },
    {
      element: <RotaProtegida />,
      children: [
        { path: '/', element: <p>painel</p> },
        { path: '/transacoes', element: <p>transações</p> },
      ],
    },
  ];
}

describe('Login', () => {
  it('valida os campos antes de chamar a API', async () => {
    const auth = authFalsa();
    renderizarRotas(rotas(), { inicial: '/login', auth });

    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument();
    expect(auth.entrar).not.toHaveBeenCalled();
  });

  it('envia e-mail e senha', async () => {
    const auth = authFalsa();
    renderizarRotas(rotas(), { inicial: '/login', auth });

    await userEvent.type(screen.getByLabelText('E-mail'), 'eu@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'segredo-123');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() =>
      expect(auth.entrar).toHaveBeenCalledWith({ email: 'eu@exemplo.com', senha: 'segredo-123' }),
    );
  });

  it('mostra o erro da API (credenciais inválidas)', async () => {
    const auth = authFalsa({
      entrar: vi.fn(async () => {
        throw new ErroApi(401, { detail: 'E-mail ou senha inválidos.' });
      }),
    });
    renderizarRotas(rotas(), { inicial: '/login', auth });

    await userEvent.type(screen.getByLabelText('E-mail'), 'eu@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'errada');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
  });

  it('mostra o aviso de muitas tentativas (429)', async () => {
    const auth = authFalsa({
      entrar: vi.fn(async () => {
        throw new ErroApi(429, {});
      }),
    });
    renderizarRotas(rotas(), { inicial: '/login', auth });

    await userEvent.type(screen.getByLabelText('E-mail'), 'eu@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Muitas tentativas/);
  });
});

describe('rotas protegidas', () => {
  it('sem sessão, manda para o login', async () => {
    renderizarRotas(rotas(), { inicial: '/transacoes' });
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('com sessão, mostra a tela', async () => {
    renderizarRotas(rotas(), {
      inicial: '/transacoes',
      auth: authFalsa({ estado: 'autenticado' }),
    });
    expect(await screen.findByText('transações')).toBeInTheDocument();
  });

  it('logado não vê o login', async () => {
    renderizarRotas(rotas(), { inicial: '/login', auth: authFalsa({ estado: 'autenticado' }) });
    expect(await screen.findByText('painel')).toBeInTheDocument();
  });

  it('enquanto verifica a sessão, as telas protegidas já aparecem (cache ou esqueleto)', () => {
    renderizarRotas(rotas(), { inicial: '/', auth: authFalsa({ estado: 'verificando' }) });
    expect(screen.getByText('painel')).toBeInTheDocument();
  });

  it('enquanto verifica a sessão, o login mostra a abertura', () => {
    renderizarRotas(rotas(), { inicial: '/login', auth: authFalsa({ estado: 'verificando' }) });
    expect(screen.getByRole('status', { name: 'Abrindo' })).toBeInTheDocument();
  });
});
