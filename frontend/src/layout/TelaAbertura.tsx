import { LoaderCircle } from 'lucide-react';

/** Enquanto a sessão é verificada ao abrir o app. */
export function TelaAbertura() {
  return (
    <div role="status" aria-label="Abrindo" className="flex min-h-dvh items-center justify-center">
      <LoaderCircle aria-hidden className="size-8 animate-spin text-destaque" />
    </div>
  );
}
