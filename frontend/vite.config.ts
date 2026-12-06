/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import { configWorkbox } from './src/pwa/configWorkbox';

// Em dev, o Vite repassa estas rotas para a API local (make run). Em produção quem faz isso
// é o nginx (nginx/default.conf.template), e o app e a API ficam na mesma origem.
const API_LOCAL = process.env.VITE_API_PROXY ?? 'http://localhost:8000';
const ROTAS_DO_BACKEND = ['/api', '/admin', '/static'];

const COR_FUNDO = '#0E1113';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": o SW novo espera; o app mostra "Nova versão disponível" (src/pwa/).
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Finanças',
        short_name: 'Finanças',
        description: 'Suas receitas, gastos e contas do mês.',
        lang: 'pt-BR',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: COR_FUNDO,
        theme_color: COR_FUNDO,
        categories: ['finance'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      // Só o shell no cache; /api/ nunca passa pelo cache do SW (src/pwa/configWorkbox.ts).
      workbox: configWorkbox,
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: Object.fromEntries(
      ROTAS_DO_BACKEND.map((rota) => [rota, { target: API_LOCAL, changeOrigin: false }]),
    ),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Bibliotecas num chunk próprio: mudam pouco, então o cache do aparelho sobrevive
        // aos deploys do app.
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules/ }],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    // e2e/ é do Playwright (pnpm e2e), não do Vitest.
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
    coverage: { provider: 'v8', include: ['src/**'], exclude: ['src/api/schema.d.ts'] },
  },
});
