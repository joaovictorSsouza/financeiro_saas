/**
 * Configuração do service worker (workbox, via vite-plugin-pwa em vite.config.ts).
 *
 * Só o shell do app vai para o cache. Respostas da API (dados financeiros) nunca passam pelo
 * cache do service worker: sem `runtimeCaching`, um `fetch` para /api/ não casa com nenhuma
 * rota do workbox e vai direto para a rede. Quem guarda dados é o TanStack Query (em
 * memória, com uma cópia curta no localStorage para a abertura: src/lib/cachePersistido.ts).
 * Há teste (configWorkbox.test.ts) e o e2e confere o sw.js gerado (e2e/sw.spec.ts).
 */
export const ROTAS_SEM_SW = [/^\/api\//, /^\/admin(\/|$)/, /^\/static\//, /^\/versao\.json$/];

export const configWorkbox = {
  globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest}'],
  // As fontes trazem subsets que o app não usa; não vale baixar tudo na instalação.
  globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
  navigateFallback: '/index.html',
  // A navegação para estas rotas não cai no index.html do cache.
  navigateFallbackDenylist: ROTAS_SEM_SW,
  cleanupOutdatedCaches: true,
  // Nenhuma rota em tempo de execução: nada fora do precache do shell é cacheado.
  runtimeCaching: [],
};
