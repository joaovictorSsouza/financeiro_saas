import { afterEach, describe, expect, it, vi } from 'vitest';

import { acompanharViewport, travarZoom } from './viewport';

class ViewportFalso extends EventTarget {
  height = 800;
  offsetTop = 0;
  mudar(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('resize'));
  }
}

function janelaFalsa(vv: ViewportFalso | null) {
  const raiz = document.documentElement;
  vi.spyOn(raiz, 'clientHeight', 'get').mockReturnValue(800);
  const scrollTo = vi.fn();
  const janela = {
    visualViewport: vv,
    document,
    scrollY: 0,
    scrollTo,
    requestAnimationFrame: (fn: FrameRequestCallback) => {
      fn(0);
      return 0;
    },
  } as unknown as Window;
  return { janela, raiz, scrollTo };
}

afterEach(() => {
  const raiz = document.documentElement;
  raiz.removeAttribute('data-teclado');
  raiz.removeAttribute('style');
  vi.restoreAllMocks();
});

describe('acompanharViewport', () => {
  it('sem visualViewport não faz nada', () => {
    const { janela, raiz } = janelaFalsa(null);
    acompanharViewport(janela)();
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('');
  });

  it('acompanha a área visível e marca o teclado aberto', () => {
    const vv = new ViewportFalso();
    const { janela, raiz } = janelaFalsa(vv);
    const parar = acompanharViewport(janela);
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('800px');
    expect(raiz.hasAttribute('data-teclado')).toBe(false);

    // Teclado de 340 px, com o Safari deslocando a área visível em 40 px.
    vv.mudar(460, 40);
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('460px');
    expect(raiz.style.getPropertyValue('--topo-visivel')).toBe('40px');
    expect(raiz.style.getPropertyValue('--fundo-visivel')).toBe('300px');
    expect(raiz.hasAttribute('data-teclado')).toBe(true);

    vv.mudar(800);
    expect(raiz.hasAttribute('data-teclado')).toBe(false);
    expect(raiz.style.getPropertyValue('--fundo-visivel')).toBe('0px');

    parar();
    vv.mudar(400);
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('800px');
  });

  it('ao abrir o teclado, mantém o campo focado à vista', () => {
    const vv = new ViewportFalso();
    const { janela } = janelaFalsa(vv);
    const campo = document.createElement('input');
    document.body.append(campo);
    campo.focus();
    const scrollIntoView = vi.fn();
    campo.scrollIntoView = scrollIntoView;
    const parar = acompanharViewport(janela);

    vv.mudar(460);
    vv.mudar(450); // continua aberto: não rola de novo
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    parar();
    campo.remove();
  });

  it('desfaz o deslocamento do documento', () => {
    const vv = new ViewportFalso();
    const { janela, scrollTo } = janelaFalsa(vv);
    const parar = acompanharViewport(janela);
    expect(scrollTo).not.toHaveBeenCalled();
    Object.assign(janela, { scrollY: 120 });
    vv.mudar(460);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    parar();
  });
});

describe('travarZoom', () => {
  it('cancela os gestos de pinça do Safari', () => {
    const parar = travarZoom(document);
    for (const nome of ['gesturestart', 'gesturechange', 'gestureend']) {
      const evento = new Event(nome, { cancelable: true });
      document.dispatchEvent(evento);
      expect(evento.defaultPrevented).toBe(true);
    }
    parar();
    const evento = new Event('gesturestart', { cancelable: true });
    document.dispatchEvent(evento);
    expect(evento.defaultPrevented).toBe(false);
  });
});
