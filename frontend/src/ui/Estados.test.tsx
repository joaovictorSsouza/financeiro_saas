import { onlineManager, useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ErroApi } from '@/api/erros';
import { comQueryClient } from '@/test/utils';

import { EstadoConsulta } from './Estados';

function Tela({ queryFn }: { queryFn: () => Promise<string> }) {
  const consulta = useQuery({ queryKey: ['teste'], queryFn });
  return <EstadoConsulta consulta={consulta}>{(dados) => <p>{dados}</p>}</EstadoConsulta>;
}

describe('EstadoConsulta', () => {
  it('mostra carregando e depois o conteúdo', async () => {
    comQueryClient(<Tela queryFn={async () => 'pronto'} />);
    expect(screen.getByRole('status', { name: 'Carregando' })).toBeInTheDocument();
    expect(await screen.findByText('pronto')).toBeInTheDocument();
  });

  it('mostra o erro com "Tentar de novo"', async () => {
    let tentativas = 0;
    const queryFn = vi.fn(async () => {
      tentativas += 1;
      if (tentativas === 1) throw new ErroApi(500, {});
      return 'voltou';
    });
    comQueryClient(<Tela queryFn={queryFn} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para carregar');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('voltou')).toBeInTheDocument();
  });

  it('sem rede, mostra a tela offline amigável', async () => {
    onlineManager.setOnline(false);
    onTestFinished(() => onlineManager.setOnline(true));
    comQueryClient(<Tela queryFn={async () => 'nunca'} />);
    expect(await screen.findByText('Você está sem conexão')).toBeInTheDocument();
  });
});
