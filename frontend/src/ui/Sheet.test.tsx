import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { Sheet } from './Sheet';

function Teste({ aoFechar }: { aoFechar: () => void }) {
  const [aberto, setAberto] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setAberto((a) => !a)}>
        alternar
      </button>
      <Sheet
        aberto={aberto}
        aoFechar={() => {
          aoFechar();
          setAberto(false);
        }}
        titulo="Painel"
      >
        <p>conteúdo</p>
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('um "close" atrasado não fecha o painel que acabou de ser reaberto', async () => {
    // Como nos navegadores: close() dispara o evento "close" depois, numa tarefa à parte.
    const eventos: Promise<void>[] = [];
    const prototipo = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    Object.defineProperty(prototipo, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(prototipo, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
        eventos.push(
          new Promise((resolver) =>
            setTimeout(() => {
              this.dispatchEvent(new Event('close'));
              resolver();
            }, 0),
          ),
        );
      },
    });
    onTestFinished(() => {
      Reflect.deleteProperty(prototipo, 'showModal');
      Reflect.deleteProperty(prototipo, 'close');
    });
    const aoFechar = vi.fn();
    render(<Teste aoFechar={aoFechar} />);
    act(() => screen.getByText('alternar').click()); // fecha (programaticamente)
    act(() => screen.getByText('alternar').click()); // reabre antes do evento chegar
    await act(() => Promise.all(eventos));

    expect(aoFechar).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText('conteúdo')).toBeInTheDocument());
  });

  it('Cancelar fecha', () => {
    const aoFechar = vi.fn();
    render(<Teste aoFechar={aoFechar} />);
    act(() => screen.getByRole('button', { name: 'Cancelar' }).click());
    expect(aoFechar).toHaveBeenCalledOnce();
  });
});
