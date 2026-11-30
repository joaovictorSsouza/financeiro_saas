import { useCallback, useEffect, useState, type ReactNode } from 'react';

import { cx } from '@/ui/classes';

import { ContextoAvisos, type Aviso } from './contextoAvisos';

type AvisoAtivo = Aviso & { id: number };

let proximoId = 1;

export function ProvedorAvisos({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<AvisoAtivo | null>(null);

  const avisar = useCallback((novo: Aviso) => {
    setAviso({ ...novo, id: proximoId++ });
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const duracao = aviso.duracao ?? (aviso.acao ? 8000 : 4000);
    const temporizador = setTimeout(() => {
      setAviso((atual) => (atual?.id === aviso.id ? null : atual));
    }, duracao);
    return () => clearTimeout(temporizador);
  }, [aviso]);

  return (
    <ContextoAvisos value={avisar}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-[calc(100px+env(safe-area-inset-bottom)+var(--fundo-visivel,0px))] z-50 mx-auto flex max-w-md justify-center"
      >
        {aviso && (
          <div
            key={aviso.id}
            role={aviso.tom === 'erro' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto flex w-full items-center gap-3 rounded-item border p-3 pl-4 text-sm shadow-2xl',
              aviso.tom === 'erro'
                ? 'border-despesa/40 bg-elevado text-despesa'
                : 'border-divisoria bg-elevado text-texto',
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span>{aviso.mensagem}</span>
              {aviso.detalhe && (
                <span
                  className={cx(
                    'text-xs',
                    aviso.detalhe.tom === 'despesa' ? 'text-despesa' : 'text-alerta',
                  )}
                >
                  {aviso.detalhe.texto}
                </span>
              )}
            </span>
            {aviso.acao && (
              <button
                type="button"
                onClick={() => {
                  aviso.acao?.aoTocar();
                  setAviso(null);
                }}
                className="min-h-11 shrink-0 px-2 font-semibold text-destaque"
              >
                {aviso.acao.rotulo}
              </button>
            )}
          </div>
        )}
      </div>
    </ContextoAvisos>
  );
}
