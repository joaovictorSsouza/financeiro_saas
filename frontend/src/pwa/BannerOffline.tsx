import { WifiOff } from 'lucide-react';

import { useOnline } from '@/lib/useOnline';

export function BannerOffline() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-30 flex items-center justify-center gap-2 bg-alerta px-4 pt-[max(env(safe-area-inset-top),8px)] pb-2 text-[13px] font-medium text-fundo"
    >
      <WifiOff aria-hidden className="size-4" />
      Sem conexão. Mostrando os últimos dados carregados.
    </div>
  );
}
