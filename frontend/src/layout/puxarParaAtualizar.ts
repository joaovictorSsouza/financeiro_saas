import { useEffect, useRef, useState, type RefObject } from 'react';

/** Quanto puxar (já com a resistência) para soltar e atualizar. */
export const LIMIAR_PX = 64;
const MAXIMO_PX = 96;
/** O indicador anda metade do dedo. */
const RESISTENCIA = 0.5;
/** Antes disso não se sabe se o gesto é vertical ou horizontal. */
const FOLGA_PX = 8;

export type EstadoPuxar = { distancia: number; atualizando: boolean };

/**
 * Puxar para atualizar no container de rolagem (`main[data-rolagem]`), com eventos de toque
 * próprios: o documento não rola (app shell travado), então não há o gesto nativo.
 *
 * Só começa se o toque nasce com a lista no topo (`scrollTop === 0`), com um dedo, sem
 * painel aberto, e o movimento é para baixo e mais vertical que horizontal; em qualquer
 * outro caso não faz nada e a rolagem normal segue. O `preventDefault` só acontece durante
 * o puxão confirmado (listener não passivo).
 */
export function usePuxarParaAtualizar(
  ref: RefObject<HTMLElement | null>,
  aoAtualizar: (() => Promise<unknown>) | undefined,
): EstadoPuxar {
  const [estado, setEstado] = useState<EstadoPuxar>({ distancia: 0, atualizando: false });
  const atualizar = useRef(aoAtualizar);
  useEffect(() => {
    atualizar.current = aoAtualizar;
  }, [aoAtualizar]);
  const ligado = aoAtualizar !== undefined;

  useEffect(() => {
    const elemento = ref.current;
    if (!elemento || !ligado) return;
    let inicio: { x: number; y: number } | null = null;
    let puxando = false;
    let distancia = 0;
    let ocupado = false;

    const aoComecar = (evento: TouchEvent) => {
      inicio = null;
      puxando = false;
      const toque = evento.touches[0];
      if (ocupado || evento.touches.length !== 1 || !toque) return;
      if (elemento.scrollTop > 0 || document.querySelector('dialog[open]')) return;
      inicio = { x: toque.clientX, y: toque.clientY };
    };

    const aoMover = (evento: TouchEvent) => {
      const toque = evento.touches[0];
      if (!inicio || !toque) return;
      const dy = toque.clientY - inicio.y;
      const dx = toque.clientX - inicio.x;
      if (!puxando) {
        if (Math.abs(dy) < FOLGA_PX && Math.abs(dx) < FOLGA_PX) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || elemento.scrollTop > 0) {
          inicio = null; // rolagem ou gesto horizontal: não é com a gente
          return;
        }
        puxando = true;
      }
      if (evento.cancelable) evento.preventDefault();
      distancia = Math.min(MAXIMO_PX, Math.max(0, dy * RESISTENCIA));
      setEstado({ distancia, atualizando: false });
    };

    const aoTerminar = () => {
      const eraPuxao = inicio !== null && puxando;
      inicio = null;
      puxando = false;
      if (!eraPuxao) return;
      const passou = distancia >= LIMIAR_PX;
      distancia = 0;
      const funcao = atualizar.current;
      if (!passou || !funcao) {
        setEstado({ distancia: 0, atualizando: false });
        return;
      }
      ocupado = true;
      setEstado({ distancia: LIMIAR_PX, atualizando: true });
      void funcao()
        .catch(() => undefined)
        .finally(() => {
          ocupado = false;
          setEstado({ distancia: 0, atualizando: false });
        });
    };

    elemento.addEventListener('touchstart', aoComecar, { passive: true });
    elemento.addEventListener('touchmove', aoMover, { passive: false });
    elemento.addEventListener('touchend', aoTerminar);
    elemento.addEventListener('touchcancel', aoTerminar);
    return () => {
      elemento.removeEventListener('touchstart', aoComecar);
      elemento.removeEventListener('touchmove', aoMover);
      elemento.removeEventListener('touchend', aoTerminar);
      elemento.removeEventListener('touchcancel', aoTerminar);
    };
  }, [ref, ligado]);

  return estado;
}
