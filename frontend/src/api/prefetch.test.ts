import { QueryClient } from '@tanstack/react-query';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { resumo } from '@/test/fixtures';

import { chaves, filtrosPadrao } from './consultas';
import { prefetchAbas } from './prefetch';

function api() {
  return apiFalsa({
    'GET /api/v1/dashboard/resumo/': () => resumo(),
    'GET /api/v1/dashboard/evolucao/': () => [],
    'GET /api/v1/ocorrencias/': () => pagina([]),
    'GET /api/v1/transacoes/': () => pagina([]),
    'GET /api/v1/contas/': () => pagina([]),
    'GET /api/v1/categorias/': () => pagina([]),
    'GET /api/v1/me/': () => ({ id: 'u', email: 'eu@exemplo.com', nome: 'Ana' }),
  });
}

describe('prefetch das abas', () => {
  it('busca em paralelo o que Início, Transações e Contas do mês mostram', async () => {
    const { chamadas } = api();
    const cliente = new QueryClient();
    await prefetchAbas(cliente, '2026-11');
    expect(chamadas.map((c) => c.caminho).sort()).toEqual(
      [
        '/api/v1/categorias/',
        '/api/v1/contas/',
        '/api/v1/dashboard/evolucao/',
        '/api/v1/dashboard/resumo/',
        '/api/v1/me/',
        '/api/v1/ocorrencias/',
        '/api/v1/transacoes/',
        '/api/v1/transacoes/',
      ].sort(),
    );
    // A mesma chave que a aba Transações usa sem filtros.
    expect(cliente.getQueryData(chaves.listaTransacoes(filtrosPadrao('2026-11')))).toBeDefined();
    expect(cliente.getQueryData(chaves.resumo('2026-11'))).toBeDefined();
  });

  it('o que ainda está fresco não é buscado de novo', async () => {
    const { chamadas } = api();
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    await prefetchAbas(cliente, '2026-11');
    const antes = chamadas.length;
    await prefetchAbas(cliente, '2026-11');
    expect(chamadas.length).toBe(antes);
  });

  it('erro numa consulta não derruba as outras', async () => {
    apiFalsa({
      'GET /api/v1/dashboard/resumo/': () => {
        throw new Error('falhou');
      },
    });
    await expect(prefetchAbas(new QueryClient(), '2026-11')).resolves.toBeDefined();
  });
});
