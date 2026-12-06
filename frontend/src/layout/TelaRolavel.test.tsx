import { act, fireEvent, render, screen } from '@testing-library/react';

import { TelaRolavel } from './TelaRolavel';

function renderizar(aoPuxar?: () => Promise<unknown>) {
  render(
    <TelaRolavel aoPuxar={aoPuxar}>
      <p>Conteúdo</p>
    </TelaRolavel>,
  );
  return screen.getByRole('main');
}

const toque = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });

/** Puxa de (x, 100) até (x + dx, 100 + dy) e solta. Devolve se o último movimento foi
 * cancelado (preventDefault). */
function puxar(main: HTMLElement, dy: number, dx = 0) {
  fireEvent.touchStart(main, toque(100, 100));
  fireEvent.touchMove(main, toque(100 + dx / 2, 100 + dy / 2));
  const seguiu = fireEvent.touchMove(main, toque(100 + dx, 100 + dy));
  fireEvent.touchEnd(main, { touches: [] });
  return !seguiu;
}

describe('puxar para atualizar', () => {
  it('puxar a partir do topo e soltar atualiza, com o indicador até terminar', async () => {
    let terminar: () => void = () => undefined;
    const aoPuxar = vi.fn(
      () =>
        new Promise<void>((resolver) => {
          terminar = resolver;
        }),
    );
    const main = renderizar(aoPuxar);
    expect(puxar(main, 300)).toBe(true); // o puxão não rola nada
    expect(aoPuxar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('progressbar', { name: 'Atualizando' })).toBeInTheDocument();
    await act(async () => {
      terminar();
      await Promise.resolve();
    });
    expect(screen.queryByRole('progressbar', { name: 'Atualizando' })).not.toBeInTheDocument();
  });

  it('um puxão curto não atualiza', () => {
    const aoPuxar = vi.fn(() => Promise.resolve());
    puxar(renderizar(aoPuxar), 60);
    expect(aoPuxar).not.toHaveBeenCalled();
  });

  it('com a lista rolada, o gesto é a rolagem normal', () => {
    const aoPuxar = vi.fn(() => Promise.resolve());
    const main = renderizar(aoPuxar);
    Object.defineProperty(main, 'scrollTop', { value: 120, configurable: true });
    expect(puxar(main, 300)).toBe(false); // nada de preventDefault
    expect(aoPuxar).not.toHaveBeenCalled();
  });

  it('rolar para cima e gestos horizontais não atualizam', () => {
    const aoPuxar = vi.fn(() => Promise.resolve());
    const main = renderizar(aoPuxar);
    expect(puxar(main, -300)).toBe(false);
    expect(puxar(main, 100, 300)).toBe(false);
    expect(aoPuxar).not.toHaveBeenCalled();
  });

  it('com um painel aberto, não atualiza', () => {
    const aoPuxar = vi.fn(() => Promise.resolve());
    const main = renderizar(aoPuxar);
    const painel = document.createElement('dialog');
    painel.setAttribute('open', '');
    document.body.append(painel);
    puxar(main, 300);
    painel.remove();
    expect(aoPuxar).not.toHaveBeenCalled();
  });

  it('sem aoPuxar, não faz nada', () => {
    const main = renderizar();
    expect(puxar(main, 300)).toBe(false);
  });
});
