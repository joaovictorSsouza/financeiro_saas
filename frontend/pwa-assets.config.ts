import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Gera os ícones do PWA a partir de public/icone.svg (`pnpm gen:icones`). Os PNGs gerados
// ficam versionados em public/.
const fundo = '#0E1113';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: fundo } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: fundo } },
  },
  images: ['public/icone.svg'],
});
