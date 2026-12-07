import { expect, test, type Page } from '@playwright/test';

import { HOJE, instalarApiFalsa } from './apiFalsa';

/**
 * Depois de qualquer escrita, as telas mostram o que está no banco **sem recarregar**: o
 * saldo do Início, "Para onde foi o dinheiro", a lista de transações e o saldo da conta.
 * A navegação é só pelo app (toques), nunca `page.goto` depois do início: um marcador no
 * `window` prova que a página não recarregou.
 */

let api: Awaited<ReturnType<typeof instalarApiFalsa>>;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${HOJE}T10:00:00-03:00`));
  api = await instalarApiFalsa(page);
});

test.afterEach(async ({ page }) => {
  expect(api.desconhecidas, 'o app chamou rotas que a API falsa não conhece').toEqual([]);
  expect(
    await page.evaluate(() => (window as { semRecarregar?: boolean }).semRecarregar),
    'a página recarregou',
  ).toBe(true);
});

async function abrir(page: Page, caminho = '/') {
  await page.goto(caminho);
  await page.evaluate(() => {
    (window as { semRecarregar?: boolean }).semRecarregar = true;
  });
}

const aba = (page: Page, nome: string) =>
  page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: nome });

async function irParaInicio(page: Page) {
  await aba(page, 'Início').tap();
  await expect(page.getByRole('region', { name: 'Disponível' })).toBeVisible();
}

/** "Na conta hoje: R$ X" no card Disponível (o saldo de hoje das contas). */
const saldoDeHoje = (page: Page, valor: string) =>
  page
    .getByRole('region', { name: 'Disponível' })
    .getByText(new RegExp(`^Na conta hoje: R\\$\\s${valor} ·`));

/** Linha da categoria em "Para onde foi o dinheiro". */
const gastoDaCategoria = (page: Page, nome: string, valor: string) =>
  page.getByRole('link', { name: new RegExp(`^${nome}: R\\$\\s${valor}, 100%`) });

async function saldoDoItau(page: Page) {
  await page.getByRole('link', { name: 'Ajustes e minhas contas' }).tap();
  await page.getByRole('link', { name: /Minhas contas/ }).tap();
  return page.getByRole('list', { name: 'Contas ativas' }).getByRole('button', { name: /Itaú/ });
}

async function lancarGasto(page: Page, valor: string) {
  await page.getByRole('link', { name: 'Novo lançamento' }).tap();
  await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).pressSequentially(valor);
  await page.getByRole('button', { name: 'Mais' }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria' });
  await seletor.getByRole('button', { name: 'Mercado' }).tap();
  await expect(seletor).toBeHidden();
  await page.getByRole('button', { name: 'Salvar gasto' }).tap();
}

test('criar um gasto atualiza o Início, a lista e o saldo da conta sem recarregar', async ({
  page,
}) => {
  await abrir(page);
  await expect(saldoDeHoje(page, '4.820,35')).toBeVisible();
  await expect(page.getByText('Nenhum gasto neste mês ainda.')).toBeVisible();

  await lancarGasto(page, '50');
  await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeHidden();

  // De volta ao Início, já com os dados novos (o formulário esperou o refetch).
  await expect(saldoDeHoje(page, '4.770,35')).toBeVisible();
  await expect(gastoDaCategoria(page, 'Alimentação', '50,00')).toBeVisible();

  await aba(page, 'Transações').tap();
  await expect(
    page.getByRole('button', { name: /^Mercado, .*R\$\s50,00\. Editar$/ }),
  ).toBeVisible();

  await irParaInicio(page);
  await expect(await saldoDoItau(page)).toContainText(/R\$\s4\.770,35/);
});

test('editar um gasto atualiza tudo sem recarregar', async ({ page }) => {
  api.semearTransacao({
    id: 't-ed',
    descricao: 'Feira',
    valor_centavos: 5000,
    categoria: 'cat-mer',
  });
  await abrir(page, '/transacoes');
  await page.getByRole('button', { name: /^Feira, .*R\$\s50,00\. Editar$/ }).tap();
  const painel = page.getByRole('dialog', { name: 'Editar transação' });
  await painel.getByLabel('Valor').fill('80,00');
  await painel.getByRole('button', { name: 'Salvar', exact: true }).tap();
  await expect(painel).toBeHidden();

  await expect(page.getByRole('button', { name: /^Feira, .*R\$\s80,00\. Editar$/ })).toBeVisible();
  expect(api.chamadas('PATCH /api/v1/transacoes/t-ed/')).toEqual([{ valor_centavos: 8000 }]);

  await irParaInicio(page);
  await expect(saldoDeHoje(page, '4.740,35')).toBeVisible();
  await expect(gastoDaCategoria(page, 'Alimentação', '80,00')).toBeVisible();
  await expect(await saldoDoItau(page)).toContainText(/R\$\s4\.740,35/);
});

test('apagar um gasto atualiza tudo sem recarregar', async ({ page }) => {
  api.semearTransacao({
    id: 't-ap',
    descricao: 'Feira',
    valor_centavos: 5000,
    categoria: 'cat-mer',
  });
  await abrir(page);
  await expect(saldoDeHoje(page, '4.770,35')).toBeVisible();

  await aba(page, 'Transações').tap();
  await page.getByRole('button', { name: /^Feira, .*R\$\s50,00\. Editar$/ }).tap();
  const painel = page.getByRole('dialog', { name: 'Editar transação' });
  await painel.getByRole('button', { name: 'Apagar transação' }).tap();
  await painel.getByRole('button', { name: 'Toque de novo para apagar' }).tap();
  await expect(painel).toBeHidden();
  await expect(page.getByRole('button', { name: /^Feira,/ })).toBeHidden();

  await irParaInicio(page);
  await expect(saldoDeHoje(page, '4.820,35')).toBeVisible();
  await expect(page.getByText('Nenhum gasto neste mês ainda.')).toBeVisible();
  await expect(await saldoDoItau(page)).toContainText(/R\$\s4\.820,35/);
});

test('conta fixa criada e paga atualiza tudo sem recarregar', async ({ page }) => {
  await abrir(page);
  await aba(page, 'Contas').tap();
  await page.getByRole('button', { name: 'Nova conta ou receita fixa' }).tap();
  const nova = page.getByRole('dialog', { name: 'Nova conta ou receita fixa' });
  await nova.getByRole('radio', { name: 'Conta a pagar' }).tap();
  await nova.getByLabel('Nome').fill('Aluguel');
  await nova.getByLabel('Valor previsto').pressSequentially('1800');
  await nova.getByLabel('Vence todo dia').fill('30');
  await nova.getByRole('button', { name: /Categoria/ }).tap();
  await page
    .getByRole('dialog', { name: 'Categoria' })
    .getByRole('button', { name: 'Moradia' })
    .tap();
  await nova.getByRole('button', { name: 'Adicionar conta fixa' }).tap();
  await expect(nova).toBeHidden();

  // Aparece na lista sem recarregar, e pagar lança o pagamento.
  await page.getByRole('button', { name: 'Marcar Aluguel como paga' }).tap();
  const marcar = page.getByRole('dialog', { name: 'Marcar como paga' });
  await marcar.getByRole('button', { name: 'Marcar como paga' }).tap();
  await expect(marcar).toBeHidden();
  await expect(page.getByRole('button', { name: 'Marcar Aluguel como paga' })).toBeHidden();
  await page.getByRole('radio', { name: 'Pagas (1)' }).tap();
  await expect(page.getByRole('button', { name: 'Desmarcar Aluguel' })).toBeVisible();
  expect(api.chamadas('POST /api/v1/transacoes/')).toEqual([
    expect.objectContaining({ valor_centavos: 180000, categoria: 'cat-mor', conta: 'conta-cc' }),
  ]);

  await irParaInicio(page);
  await expect(saldoDeHoje(page, '3.020,35')).toBeVisible();
  await expect(gastoDaCategoria(page, 'Moradia', '1\\.800,00')).toBeVisible();

  await aba(page, 'Transações').tap();
  await expect(
    page.getByRole('button', { name: /^Aluguel, .*R\$\s1\.800,00\. Editar$/ }),
  ).toBeVisible();

  await irParaInicio(page);
  await expect(await saldoDoItau(page)).toContainText(/R\$\s3\.020,35/);
});

test('salvar enquanto o prefetch do resumo ainda está a caminho mostra o valor novo no Início', async ({
  page,
}) => {
  // A causa do bug: em Transações, o resumo do Início só é buscado pelo prefetch das abas.
  // Lido antes da gravação, ele chegava depois dela, apagava a invalidação e o Início
  // mostrava o saldo antigo por até 60 s (staleTime).
  api.semearTransacao({
    id: 't-ed',
    descricao: 'Feira',
    valor_centavos: 5000,
    categoria: 'cat-mer',
  });
  api.atrasar('GET /api/v1/dashboard/resumo/', 6000);
  await abrir(page, '/transacoes');
  await page.getByRole('button', { name: /^Feira, .*R\$\s50,00\. Editar$/ }).tap();
  const painel = page.getByRole('dialog', { name: 'Editar transação' });
  await painel.getByLabel('Valor').fill('80,00');
  await painel.getByRole('button', { name: 'Salvar', exact: true }).tap();
  await expect(painel).toBeHidden();

  await aba(page, 'Início').tap();
  await expect(saldoDeHoje(page, '4.740,35')).toBeVisible();
  // Depois de a resposta antiga chegar, o valor novo continua.
  await page.waitForTimeout(6500);
  await expect(saldoDeHoje(page, '4.740,35')).toBeVisible();
});

test('puxar para atualizar busca de novo o que mudou no banco', async ({ page }) => {
  await abrir(page);
  await expect(saldoDeHoje(page, '4.820,35')).toBeVisible();
  // Uma mudança feita em outro aparelho.
  api.semearTransacao({
    id: 't-fora',
    descricao: 'Padaria',
    valor_centavos: 1000,
    categoria: 'cat-mer',
  });

  // O WebKit do Playwright não simula arrasto: toques sintéticos no container de rolagem.
  // (o WebKit não deixa construir Touch: eventos com a lista de toques definida à mão).
  await page.evaluate(() => {
    const main = document.querySelector('main[data-rolagem]');
    if (!main) throw new Error('sem main');
    const disparar = (tipo: string, y: number | null) => {
      const evento = new Event(tipo, { bubbles: true, cancelable: true });
      const toques = y === null ? [] : [{ clientX: 180, clientY: y }];
      Object.defineProperty(evento, 'touches', { value: toques });
      main.dispatchEvent(evento);
    };
    disparar('touchstart', 150);
    disparar('touchmove', 250);
    disparar('touchmove', 400);
    disparar('touchend', null);
  });
  await expect(saldoDeHoje(page, '4.810,35')).toBeVisible();
});
