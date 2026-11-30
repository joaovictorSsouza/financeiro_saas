import { keepPreviousData, onlineManager, useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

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

  it('ao trocar de chave, mantém os dados anteriores esmaecidos até os novos chegarem', async () => {
    let liberar: () => void = () => undefined;
    function TelaDoMes({ mes }: { mes: string }) {
      const consulta = useQuery({
        queryKey: ['mes', mes],
        queryFn: () =>
          mes === 'nov'
            ? Promise.resolve('dados de nov')
            : new Promise<string>((r) => (liberar = () => r('dados de dez'))),
        placeholderData: keepPreviousData,
      });
      return <EstadoConsulta consulta={consulta}>{(dados) => <p>{dados}</p>}</EstadoConsulta>;
    }
    function Pai() {
      const [mes, setMes] = useState('nov');
      return (
        <>
          <button type="button" onClick={() => setMes('dez')}>
            próximo
          </button>
          <TelaDoMes mes={mes} />
        </>
      );
    }
    comQueryClient(<Pai />);
    expect(await screen.findByText('dados de nov')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'próximo' }));
    const anterior = screen.getByText('dados de nov');
    expect(anterior.parentElement).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('status', { name: 'Carregando' })).not.toBeInTheDocument();

    liberar();
    expect(await screen.findByText('dados de dez')).toBeInTheDocument();
    expect(screen.getByText('dados de dez').parentElement).not.toHaveAttribute('aria-busy');
  });

  it('sem rede, mostra a tela offline amigável', async () => {
    onlineManager.setOnline(false);
    onTestFinished(() => onlineManager.setOnline(true));
    comQueryClient(<Tela queryFn={async () => 'nunca'} />);
    expect(await screen.findByText('Você está sem conexão')).toBeInTheDocument();
  });
});
