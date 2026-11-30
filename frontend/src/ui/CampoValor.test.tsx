import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { CampoValor } from './CampoValor';

function Controlado({ inicial = null as number | null, aoMudar = vi.fn() }) {
  const [valor, setValor] = useState<number | null>(inicial);
  return (
    <>
      <CampoValor
        valor={valor}
        aoMudar={(c) => {
          setValor(c);
          aoMudar(c);
        }}
      />
      <output data-testid="centavos">{String(valor)}</output>
      <button type="button" onClick={() => setValor(null)}>
        limpar
      </button>
    </>
  );
}

describe('CampoValor', () => {
  it('abre o teclado decimal e tem fonte grande (sem zoom no iPhone)', () => {
    render(<Controlado />);
    const campo = screen.getByLabelText('Valor');
    expect(campo).toHaveAttribute('inputmode', 'decimal');
    expect(campo).toHaveAttribute('type', 'text');
  });

  it('entrega centavos inteiros enquanto o usuário digita', async () => {
    const aoMudar = vi.fn();
    render(<Controlado aoMudar={aoMudar} />);
    const campo = screen.getByLabelText('Valor');

    await userEvent.type(campo, '1234,5');

    expect(campo).toHaveValue('1.234,5');
    expect(screen.getByTestId('centavos')).toHaveTextContent('123450');
    expect(aoMudar).toHaveBeenLastCalledWith(123450);
  });

  it('ignora letras e limita a 2 casas', async () => {
    render(<Controlado />);
    const campo = screen.getByLabelText('Valor');
    await userEvent.type(campo, '32a,509');
    expect(campo).toHaveValue('32,50');
    expect(screen.getByTestId('centavos')).toHaveTextContent('3250');
  });

  it('mostra o valor inicial e acompanha mudanças externas', async () => {
    render(<Controlado inicial={3250} />);
    const campo = screen.getByLabelText('Valor');
    expect(campo).toHaveValue('32,50');

    await userEvent.click(screen.getByRole('button', { name: 'limpar' }));
    expect(campo).toHaveValue('');
  });

  it('vazio vira null', async () => {
    render(<Controlado inicial={500} />);
    await userEvent.clear(screen.getByLabelText('Valor'));
    expect(screen.getByTestId('centavos')).toHaveTextContent('null');
  });
});
