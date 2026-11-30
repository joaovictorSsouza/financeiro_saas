import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { EntradaValorLinha, Interruptor } from './Formulario';

function Valor({ permitirNegativo = false, aoMudar = vi.fn() }) {
  const [valor, setValor] = useState<number | null>(null);
  return (
    <EntradaValorLinha
      aria-label="Saldo"
      valor={valor}
      permitirNegativo={permitirNegativo}
      aoMudar={(c) => {
        setValor(c);
        aoMudar(c);
      }}
    />
  );
}

describe('EntradaValorLinha', () => {
  it('aceita "-" no início quando permitido', async () => {
    const aoMudar = vi.fn();
    render(<Valor permitirNegativo aoMudar={aoMudar} />);
    await userEvent.type(screen.getByLabelText('Saldo'), '-1234,5');
    expect(screen.getByLabelText('Saldo')).toHaveValue('-1.234,5');
    expect(aoMudar).toHaveBeenLastCalledWith(-123450);
  });

  it('ignora o "-" quando não é permitido', async () => {
    const aoMudar = vi.fn();
    render(<Valor aoMudar={aoMudar} />);
    await userEvent.type(screen.getByLabelText('Saldo'), '-50');
    expect(aoMudar).toHaveBeenLastCalledWith(5000);
  });

  it('abre o teclado decimal', () => {
    render(<Valor />);
    expect(screen.getByLabelText('Saldo')).toHaveAttribute('inputmode', 'decimal');
  });
});

it('Interruptor é um switch acessível', async () => {
  const aoMudar = vi.fn();
  render(<Interruptor ligado={false} aoMudar={aoMudar} rotulo="Ignorar" />);
  const chave = screen.getByRole('switch', { name: 'Ignorar' });
  expect(chave).toHaveAttribute('aria-checked', 'false');
  await userEvent.click(chave);
  expect(aoMudar).toHaveBeenCalledWith(true);
});
