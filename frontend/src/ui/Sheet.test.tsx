import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { simularDialogoNativo } from '@/test/dialogo';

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
    const eventos = simularDialogoNativo();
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

  it('fechar um painel aninhado (seletor dentro do formulário) não fecha o de fora', async () => {
    const eventos = simularDialogoNativo();
    const aoFecharFora = vi.fn();
    render(<Aninhados aoFecharFora={aoFecharFora} />);
    act(() => screen.getByText('abrir seletor').click());
    act(() => screen.getByText('escolher').click());
    await act(() => Promise.all(eventos));

    const interno = document.querySelector('dialog[aria-label="Interno"]');
    act(() => {
      interno?.dispatchEvent(new Event('cancel', { cancelable: true })); // Esc no painel de dentro
    });

    expect(aoFecharFora).not.toHaveBeenCalled();
    expect(screen.getByText('formulário')).toBeInTheDocument();
  });
});

function Aninhados({ aoFecharFora }: { aoFecharFora: () => void }) {
  const [interno, setInterno] = useState(false);
  return (
    <Sheet aberto aoFechar={aoFecharFora} titulo="Externo">
      <p>formulário</p>
      <button type="button" onClick={() => setInterno(true)}>
        abrir seletor
      </button>
      <Sheet aberto={interno} aoFechar={() => setInterno(false)} titulo="Interno">
        <button type="button" onClick={() => setInterno(false)}>
          escolher
        </button>
      </Sheet>
    </Sheet>
  );
}
