import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

/**
 * O service worker gerado no build (dist/sw.js, o mesmo da imagem de produção) não cacheia
 * nada de /api/: só o precache do shell, sem rotas em tempo de execução. O build é o do
 * `webServer` do Playwright.
 */
const sw = () => readFileSync(fileURLToPath(new URL('../dist/sw.js', import.meta.url)), 'utf8');

test('o service worker não tem estratégia de cache em tempo de execução', () => {
  const codigo = sw();
  for (const estrategia of ['NetworkFirst', 'CacheFirst', 'StaleWhileRevalidate', 'NetworkOnly']) {
    expect(codigo, `o sw.js não deveria usar ${estrategia}`).not.toContain(estrategia);
  }
  // Uma única rota registrada: a navegação do SPA (NavigationRoute), com /api fora dela.
  expect(codigo.match(/registerRoute\(/g) ?? []).toHaveLength(1);
  expect(codigo).toContain('NavigationRoute');
  expect(codigo).toMatch(/denylist:\[[^\]]*\\\/api\\\//);
});

test('nada de /api/ entra no precache', () => {
  const lista = /precacheAndRoute\((\[.*?\])/s.exec(sw())?.[1] ?? '';
  expect(lista).not.toBe('');
  expect(lista).not.toMatch(/api\//);
});
