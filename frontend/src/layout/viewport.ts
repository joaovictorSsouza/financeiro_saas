/**
 * Layout travado no iPhone: acompanha a área visível (visualViewport) e bloqueia a pinça.
 *
 * No Safari, o teclado não encolhe a página: ele cobre a parte de baixo e desloca a área
 * visível. Aqui o app passa a ocupar só o que está visível:
 * - `--altura-visivel` e `--topo-visivel` posicionam o `#root` (src/index.css);
 * - `--fundo-visivel` é a altura coberta embaixo (teclado), usada pelos painéis e avisos;
 * - `data-teclado` no `<html>` esconde a barra inferior enquanto o teclado está aberto.
 */

/** Diferença mínima (px) entre a página e a área visível para considerar o teclado aberto. */
const LIMIAR_TECLADO = 120;

export function acompanharViewport(janela: Window = window): () => void {
  const vv = janela.visualViewport;
  if (!vv) return () => undefined;
  const raiz = janela.document.documentElement;

  const atualizar = () => {
    const alturaPagina = raiz.clientHeight;
    const altura = Math.round(vv.height);
    const topo = Math.max(0, Math.round(vv.offsetTop));
    const fundo = Math.max(0, alturaPagina - topo - altura);
    raiz.style.setProperty('--altura-visivel', `${String(altura)}px`);
    raiz.style.setProperty('--topo-visivel', `${String(topo)}px`);
    raiz.style.setProperty('--fundo-visivel', `${String(fundo)}px`);

    const teclado = alturaPagina - altura > LIMIAR_TECLADO;
    if (teclado) {
      if (!raiz.hasAttribute('data-teclado')) {
        raiz.setAttribute('data-teclado', '');
        // A área de conteúdo encolheu: o campo focado continua à vista.
        const focado = janela.document.activeElement;
        if (focado instanceof HTMLElement && focado !== janela.document.body) {
          janela.requestAnimationFrame(() => focado.scrollIntoView({ block: 'nearest' }));
        }
      }
    } else {
      raiz.removeAttribute('data-teclado');
    }
    // O documento não rola; se o Safari o deslocou ao focar um campo, volta para o topo.
    if (janela.scrollY !== 0) janela.scrollTo(0, 0);
  };

  atualizar();
  vv.addEventListener('resize', atualizar);
  vv.addEventListener('scroll', atualizar);
  return () => {
    vv.removeEventListener('resize', atualizar);
    vv.removeEventListener('scroll', atualizar);
  };
}

/**
 * Sem zoom por pinça. O iOS ignora `user-scalable=no` no Safari, mas respeita o cancelamento
 * dos eventos de gesto (próprios do WebKit). O toque duplo é tratado no CSS
 * (`touch-action: manipulation`).
 */
export function travarZoom(documento: Document = document): () => void {
  const cancelar = (evento: Event) => evento.preventDefault();
  const eventos = ['gesturestart', 'gesturechange', 'gestureend'] as const;
  for (const nome of eventos) documento.addEventListener(nome, cancelar, { passive: false });
  return () => {
    for (const nome of eventos) documento.removeEventListener(nome, cancelar);
  };
}
