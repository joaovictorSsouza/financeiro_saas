import { useRegisterSW } from 'virtual:pwa-register/react';

import { Botao } from '@/ui/Botao';

const UMA_HORA = 60 * 60 * 1000;

/**
 * Registra o service worker e avisa quando há versão nova. O SW novo fica esperando até o
 * usuário tocar em "Atualizar" (registerType "prompt"), para não trocar o app no meio de um
 * lançamento.
 */
export function AvisoAtualizacao() {
  const {
    needRefresh: [temVersaoNova, setTemVersaoNova],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registro) {
      if (!registro) return;
      // No iPhone o PWA fica dias aberto em segundo plano: procura versão nova ao voltar
      // para o app e de hora em hora.
      const verificar = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registro.update();
      };
      document.addEventListener('visibilitychange', verificar);
      setInterval(verificar, UMA_HORA);
    },
  });

  if (!temVersaoNova) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 bottom-[calc(100px+env(safe-area-inset-bottom)+var(--fundo-visivel,0px))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-item border border-divisoria bg-elevado p-3 pl-4 shadow-2xl"
    >
      <span className="flex-1 text-sm">Nova versão disponível</span>
      <Botao variante="fantasma" tamanho="normal" onClick={() => setTemVersaoNova(false)}>
        Depois
      </Botao>
      <Botao tamanho="normal" onClick={() => void updateServiceWorker(true)}>
        Atualizar
      </Botao>
    </div>
  );
}
