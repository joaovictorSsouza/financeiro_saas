import { defineConfig, devices } from '@playwright/test';

// Ponta a ponta no WebKit (o motor do Safari) emulando o iPhone. A API é falsa
// (e2e/apiFalsa.ts): os testes cobrem o app, sem backend nem banco.
const PORTA = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORTA}`,
    // O service worker não deve se meter entre o app e a API falsa.
    serviceWorkers: 'block',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'iphone-webkit', use: { ...devices['iPhone 15'] } }],
  webServer: {
    // O build de produção, servido pelo preview do Vite.
    command: `npx vite build && npx vite preview --port ${PORTA} --strictPort`,
    url: `http://localhost:${PORTA}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
