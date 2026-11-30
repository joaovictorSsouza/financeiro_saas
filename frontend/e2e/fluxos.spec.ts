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

test('criar categoria, definir o orçamento e lançar até ver o aviso de 80%', async ({ page }) => {
  await page.goto('/ajustes');
  await page.getByRole('link', { name: /Categorias/ }).tap();
  await page.getByRole('button', { name: 'Nova categoria' }).tap();
  let painel = page.getByRole('dialog', { name: 'Nova categoria' });
  await painel.getByLabel('Nome').fill('Pets');
  await painel.getByRole('button', { name: 'Pets' }).tap();
  await painel.getByRole('button', { name: 'Roxo' }).tap();
  await painel.getByRole('button', { name: 'Adicionar categoria' }).tap();
  await expect(page.getByText('Categoria adicionada.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Categorias de gasto' })).toContainText('Pets');

  await page.goto('/ajustes/orcamentos');
  await page.getByRole('button', { name: 'Novo orçamento' }).tap();
  painel = page.getByRole('dialog', { name: 'Novo orçamento' });
  await painel.getByRole('button', { name: /Categoria/ }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria do orçamento' });
  await seletor.getByRole('button', { name: 'Pets' }).tap();
  await expect(seletor).toBeHidden();
  await painel.getByLabel('Limite no mês').pressSequentially('100');
  await painel.getByRole('button', { name: 'Criar orçamento' }).tap();
  await expect(page.getByText('Orçamento criado e repetido em 11 meses.')).toBeVisible();
  expect(api.chamadas('POST /api/v1/orcamentos/')).toEqual([
    expect.objectContaining({ limite_centavos: 10000, repetir: true }),
  ]);

  await page.goto('/lancamento');
  await page.getByLabel('Valor', { exact: true }).pressSequentially('85');
  await page.getByRole('button', { name: 'Pets' }).tap();
  await page.getByRole('button', { name: 'Salvar gasto' }).tap();
  const aviso = page.getByRole('status');
  await expect(aviso).toContainText('Gasto de R$ 85,00 salvo.');
  await expect(aviso).toContainText('Pets chegou a 85% do orçamento do mês.');

  await page.goto('/ajustes/orcamentos');
  await expect(page.getByRole('progressbar', { name: 'Orçamento de Pets' })).toHaveAttribute(
    'aria-valuenow',
    '85',
  );
});

test('criar uma regra vendo a prévia e aplicar às transações existentes', async ({ page }) => {
  for (const [id, descricao] of [
    ['t-u1', 'UBER *TRIP 12/11'],
    ['t-u2', 'Uber trip'],
    ['t-p', 'Padaria'],
  ] as const) {
    api.estado.transacoes.push({
      id,
      descricao,
      data: '2026-11-10',
      valor_centavos: 2500,
      tipo: 'saida',
      categoria: null,
      categoria_definida_manualmente: false,
    });
  }
  await page.goto('/ajustes/regras');
  await expect(page.getByText('Nenhuma regra ainda')).toBeVisible();
  await page.getByRole('button', { name: 'Nova regra' }).tap();
  const painel = page.getByRole('dialog', { name: 'Nova regra' });
  await painel.getByLabel('Texto').fill('uber');
  await painel.getByRole('button', { name: /Categoria/ }).tap();
  await page
    .getByRole('dialog', { name: 'Categoria' })
    .getByRole('button', { name: 'Transporte' })
    .tap();
  await expect(painel.getByText('Pegaria 2 transações.')).toBeVisible();
  await painel.getByRole('button', { name: 'Criar regra' }).tap();
  await expect(page.getByText(/Regra criada/)).toBeVisible();

  await page.getByRole('button', { name: 'Aplicar às transações existentes' }).tap();
  await expect(page.getByText('2 transações mudaram de categoria.')).toBeVisible();
  expect(api.estado.transacoes.filter((t) => t.categoria === 'cat-tra')).toHaveLength(2);
});

test('exportar o CSV do mês pelos Ajustes', async ({ page }) => {
  await page.goto('/ajustes');
  await page.getByRole('button', { name: /Exportar CSV/ }).tap();
  const painel = page.getByRole('dialog', { name: 'Exportar CSV' });
  await expect(painel.getByLabel('Mês')).toHaveValue('2026-11');
  await painel.getByRole('button', { name: 'Gerar arquivo' }).tap();
  await expect(painel.getByText('transacoes_2026-11.csv')).toBeVisible();
  // No WebKit do Playwright não há Web Share: o app baixa o arquivo.
  const download = page.waitForEvent('download');
  await painel.getByRole('button', { name: /arquivo$/ }).tap();
  expect((await download).suggestedFilename()).toBe('transacoes_2026-11.csv');
});

test('análises: trocar o período, ver a evolução e transformar a assinatura em conta fixa', async ({
  page,
}) => {
  await page.goto('/analises');
  await expect(page.getByText('Novembro × outubro')).toBeVisible();
  await expect(page.getByText('R$ 535 a menos')).toBeVisible();

  await page.getByRole('radio', { name: 'Ano' }).tap();
  await expect(page.getByText('2026 × 2025 (jan–nov)')).toBeVisible();
  expect(
    api.chamadas('GET /api/v1/dashboard/analises/').length,
    'uma consulta por período',
  ).toBeGreaterThanOrEqual(2);

  await page.getByRole('button', { name: /^Alimentação:/ }).tap();
  const evolucao = page.getByRole('dialog', { name: 'Evolução de Alimentação' });
  await expect(evolucao.getByRole('img', { name: /Gasto mensal em Alimentação/ })).toBeVisible();
  await evolucao.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(evolucao).toBeHidden();

  const assinaturas = page.getByRole('region', { name: 'Assinaturas detectadas' });
  await expect(assinaturas).toContainText('R$ 77,80/mês');
  await assinaturas.getByRole('button', { name: 'Transformar em conta fixa' }).first().tap();
  const painel = page.getByRole('dialog', { name: 'Nova conta fixa' });
  await expect(painel.getByLabel('Nome')).toHaveValue('NETFLIX.COM');
  await expect(painel.getByLabel('Valor previsto')).toHaveValue('55,90');
  await painel.getByRole('button', { name: 'Adicionar conta fixa' }).tap();
  await expect(page.getByText(/Conta fixa cadastrada/)).toBeVisible();
  await expect(painel).toBeHidden();
  expect(api.chamadas('POST /api/v1/recorrencias/')).toEqual([
    expect.objectContaining({
      tipo: 'conta',
      nome: 'NETFLIX.COM',
      valor_previsto_centavos: 5590,
      dia_do_mes: 12,
      categoria: 'cat-mor',
      conta_padrao: 'conta-cc',
    }),
  ]);
  // Virou conta fixa: sai das assinaturas detectadas.
  await expect(assinaturas).not.toContainText('NETFLIX.COM');
  await expect(assinaturas).toContainText('R$ 21,90/mês');
});
