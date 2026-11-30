import { expect, test, type Locator, type Page } from '@playwright/test';

import { HOJE, instalarApiFalsa } from './apiFalsa';

let api: Awaited<ReturnType<typeof instalarApiFalsa>>;

test.beforeEach(async ({ page }) => {
  // "Hoje" fixo, como nos testes de componente (o relógio continua andando para os timers).
  await page.clock.setFixedTime(new Date(`${HOJE}T10:00:00-03:00`));
  api = await instalarApiFalsa(page);
});

test.afterEach(() => {
  expect(api.desconhecidas, 'o app chamou rotas que a API falsa não conhece').toEqual([]);
});

/** Nomes dos blocos de categoria no seletor aberto. */
async function categoriasDoSeletor(seletor: Locator) {
  return seletor.locator('section button').allTextContents();
}

async function abrirCadastroFixo(page: Page, tipo: 'Receita' | 'Conta a pagar') {
  await page.goto('/contas');
  await page.getByRole('button', { name: 'Nova conta ou receita fixa' }).tap();
  const painel = page.getByRole('dialog', { name: 'Nova conta ou receita fixa' });
  await painel.getByRole('radio', { name: tipo }).tap();
  return painel;
}

test('cadastrar receita fixa escolhendo a categoria', async ({ page }) => {
  const painel = await abrirCadastroFixo(page, 'Receita');
  await painel.getByLabel('Nome').fill('Salário');
  await painel.getByLabel('Valor previsto').pressSequentially('8500');
  await painel.getByLabel('Cai todo dia').fill('5');

  await painel.getByRole('button', { name: /Categoria/ }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria' });
  await expect(seletor).toBeVisible();
  expect(await categoriasDoSeletor(seletor)).toEqual(['Salário', 'Outras receitas']);
  await seletor.getByRole('button', { name: 'Salário' }).tap();

  // O bug: escolher a categoria fechava o formulário inteiro e voltava para Contas do mês.
  await expect(seletor).toBeHidden();
  await expect(painel).toBeVisible();
  await expect(painel.getByLabel('Nome')).toHaveValue('Salário');
  await expect(painel.getByRole('button', { name: /Categoria/ })).toContainText('Salário');

  await painel.getByRole('button', { name: 'Adicionar receita fixa' }).tap();
  await expect(page.getByText('Cadastrada. Ela já aparece nas contas do mês.')).toBeVisible();
  await expect(painel).toBeHidden();
  expect(api.chamadas('POST /api/v1/recorrencias/')).toEqual([
    expect.objectContaining({
      tipo: 'receita',
      nome: 'Salário',
      valor_previsto_centavos: 850000,
      dia_do_mes: 5,
      categoria: 'cat-sal',
    }),
  ]);
});

test('cadastrar conta fixa', async ({ page }) => {
  const painel = await abrirCadastroFixo(page, 'Conta a pagar');
  await painel.getByLabel('Nome').fill('Aluguel');
  await painel.getByLabel('Valor previsto').pressSequentially('1800');
  await painel.getByLabel('Vence todo dia').fill('30');

  await painel.getByRole('button', { name: /Categoria/ }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria' });
  await expect(seletor).toBeVisible();
  expect(await categoriasDoSeletor(seletor)).toEqual([
    'Alimentação',
    'Mercado',
    'Transporte',
    'Moradia',
  ]);
  await seletor.getByRole('button', { name: 'Moradia' }).tap();
  await expect(seletor).toBeHidden();
  await expect(painel.getByRole('button', { name: /Categoria/ })).toContainText('Moradia');

  await painel.getByRole('button', { name: 'Adicionar conta fixa' }).tap();
  await expect(page.getByText('Cadastrada. Ela já aparece nas contas do mês.')).toBeVisible();
  expect(api.chamadas('POST /api/v1/recorrencias/')).toEqual([
    expect.objectContaining({
      tipo: 'conta',
      nome: 'Aluguel',
      valor_previsto_centavos: 180000,
      dia_do_mes: 30,
      categoria: 'cat-mor',
    }),
  ]);
  // A conta nova aparece na lista do mês.
  await expect(page.getByRole('main').getByText('Aluguel')).toBeVisible();
});

test('lançamento rápido', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Novo lançamento' }).tap();
  await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeVisible();

  await page.getByLabel('Valor', { exact: true }).pressSequentially('32,50');
  // "Mais" abre o painel com todas as categorias (inclusive as subcategorias).
  await page.getByRole('button', { name: 'Mais' }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria' });
  await seletor.getByRole('button', { name: 'Mercado' }).tap();
  await expect(seletor).toBeHidden();
  await expect(page.getByRole('button', { name: 'Mercado', pressed: true })).toBeVisible();

  await page.getByRole('button', { name: 'Salvar gasto' }).tap();
  await expect(page.getByText(/Gasto de R\$\s32,50 salvo\./)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeHidden();
  expect(api.chamadas('POST /api/v1/transacoes/')).toEqual([
    {
      tipo: 'saida',
      valor_centavos: 3250,
      categoria: 'cat-mer',
      conta: 'conta-cc',
      data: HOJE,
      descricao: 'Mercado',
    },
  ]);
});

test('pagar fatura do cartão', async ({ page }) => {
  await page.goto('/ajustes/contas');
  await page.getByRole('button', { name: /Nubank/ }).tap();
  const edicao = page.getByRole('dialog', { name: 'Editar conta' });
  await edicao.getByRole('button', { name: 'Pagar fatura' }).tap();

  const pagar = page.getByRole('dialog', { name: 'Pagar fatura' });
  await expect(pagar.getByText(/vence em 15 dez: R\$\s980,00/)).toBeVisible();
  await expect(pagar.getByLabel('Pagar com')).toHaveValue('conta-cc');
  await pagar.getByRole('button', { name: 'Pagar fatura' }).tap();

  await expect(page.getByText(/Pagamento de R\$\s980,00 lançado\./)).toBeVisible();
  await expect(pagar).toBeHidden();
  expect(api.chamadas('POST /api/v1/transferencias/')).toEqual([
    { origem: 'conta-cc', destino: 'conta-cartao', valor_centavos: 98000, data: HOJE },
  ]);
});
