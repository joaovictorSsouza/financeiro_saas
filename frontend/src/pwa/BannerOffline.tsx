import { WifiOff } from 'lucide-react';

import { useOnline } from '@/lib/useOnline';

export function BannerOffline() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-center gap-2 bg-alerta px-4 py-2 text-[13px] font-medium text-fundo"
    >
      <WifiOff aria-hidden className="size-4" />
      Sem conexão. Mostrando os últimos dados carregados.
    </div>
  );
}
