import { ROTAS_SEM_SW, configWorkbox } from './configWorkbox';

describe('service worker', () => {
  it('não tem cache em tempo de execução: /api/ vai sempre para a rede', () => {
    expect(configWorkbox.runtimeCaching).toEqual([]);
  });

  it('o precache é só do shell (arquivos estáticos do build), sem nada de /api/', () => {
    for (const padrao of configWorkbox.globPatterns) {
      expect(padrao).not.toMatch(/api|json/);
    }
  });

  it.each([
    '/api/v1/dashboard/resumo/',
    '/api/health/',
    '/admin/',
    '/static/x.css',
    '/versao.json',
  ])('a navegação para %s não cai no index.html do cache', (rota) => {
    expect(ROTAS_SEM_SW.some((regex) => regex.test(rota))).toBe(true);
  });

  it.each(['/', '/transacoes', '/ajustes/contas'])('as rotas do app caem no shell (%s)', (rota) => {
    expect(ROTAS_SEM_SW.some((regex) => regex.test(rota))).toBe(false);
  });
});
