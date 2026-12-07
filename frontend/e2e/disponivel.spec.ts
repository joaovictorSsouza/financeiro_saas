import { expect, test, type Page } from '@playwright/test';

import { HOJE, instalarApiFalsa } from './apiFalsa';

/**
 * "Quanto posso gastar de verdade": o card Disponível (na conta hoje − já reservado) muda
 * como as invariantes do CLAUDE.md mandam, sem recarregar a página.
 */

let api: Awaited<ReturnType<typeof instalarApiFalsa>>;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${HOJE}T10:00:00-03:00`));
  api = await instalarApiFalsa(page);
  // R$ 400 de Lazer a pagar no dia 30 (o caso real).
  api.semearContaFixa({ nome: 'Lazer', valor: 40000, dia: 30, categoria: 'cat-mor' });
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

const card = (page: Page) => page.getByRole('region', { name: 'Disponível' });
const aba = (page: Page, nome: string) =>
  page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: nome });

/** Confere o valor grande, "Na conta hoje" e "Já reservado" (valores sem o "R$ "). */
async function conferirCard(
  page: Page,
  { disponivel, naConta, reservado }: { disponivel: string; naConta: string; reservado: string },
) {
  await expect(
    page.getByRole('button', { name: new RegExp(`^Disponível: R\\$\\s${disponivel}\\.`) }),
  ).toBeVisible();
  await expect(card(page).getByText(/^Na conta hoje:/)).toHaveText(
    new RegExp(`Na conta hoje: R\\$\\s${naConta} · Já reservado: R\\$\\s${reservado}`),
  );
}

/** A linha do fim do mês projetado e a do "A receber" no card. */
const linhaDaProjecao = (page: Page, rotulo: RegExp) =>
  card(page).getByLabel('Projeção').locator('div').filter({ hasText: rotulo });

test('ajustar o saldo deixa o Disponível certo (caso real: R$ 1.300 − R$ 400 = R$ 900)', async ({
  page,
}) => {
  await abrir(page);
  await conferirCard(page, {
    disponivel: '4\\.420,35',
    naConta: '4\\.820,35',
    reservado: '400,00',
  });

  await card(page).getByRole('button', { name: 'Ajustar saldo' }).tap();
  const painel = page.getByRole('dialog', { name: 'Ajustar saldo' });
  await painel.getByLabel('Saldo no app do banco').pressSequentially('1300');
  const previa = painel.getByLabel('Antes e depois');
  await expect(previa.locator('div').filter({ hasText: /^Disponível/ })).toContainText(
    /R\$\s900,00/,
  );
  await painel.getByRole('button', { name: 'Confirmar ajuste' }).tap();
  await expect(painel).toBeHidden();
  expect(api.chamadas('POST /api/v1/contas/conta-cc/ajustar-saldo/')).toEqual([
    { saldo_centavos: 130000 },
  ]);

  await conferirCard(page, { disponivel: '900,00', naConta: '1\\.300,00', reservado: '400,00' });
  await expect(linhaDaProjecao(page, /projetado/)).toContainText(/R\$\s900,00/);
});

test('lançar uma despesa derruba o saldo atual e o Disponível pelo mesmo valor', async ({
  page,
}) => {
  await abrir(page);
  await conferirCard(page, {
    disponivel: '4\\.420,35',
    naConta: '4\\.820,35',
    reservado: '400,00',
  });

  await page.getByRole('link', { name: 'Novo lançamento' }).tap();
  await page.getByLabel('Valor', { exact: true }).pressSequentially('50');
  await page.getByRole('button', { name: 'Mais' }).tap();
  const seletor = page.getByRole('dialog', { name: 'Categoria' });
  await seletor.getByRole('button', { name: 'Mercado' }).tap();
  await expect(seletor).toBeHidden();
  await page.getByRole('button', { name: 'Salvar gasto' }).tap();

  await aba(page, 'Início').tap();
  await conferirCard(page, {
    disponivel: '4\\.370,35',
    naConta: '4\\.770,35',
    reservado: '400,00',
  });
});

test('pagar uma conta pendente pelo painel: o reservado cai e o Disponível fica igual', async ({
  page,
}) => {
  await abrir(page);
  await conferirCard(page, {
    disponivel: '4\\.420,35',
    naConta: '4\\.820,35',
    reservado: '400,00',
  });

  await page.getByRole('button', { name: /^Disponível: .*Ver o que entrou no cálculo$/ }).tap();
  const painel = page.getByRole('dialog', { name: 'O que entrou no cálculo' });
  const contasDoMes = painel.getByRole('region', { name: 'Contas do mês' });
  await expect(contasDoMes.getByText('Lazer')).toBeVisible();
  await contasDoMes.getByRole('button', { name: 'Marcar como paga' }).tap();

  const marcar = page.getByRole('dialog', { name: 'Marcar como paga' });
  // No painel do Início, marcar sempre lança o pagamento.
  await expect(marcar.getByRole('switch')).toHaveCount(0);
  await marcar.getByRole('button', { name: 'Marcar como paga' }).tap();
  await expect(page.getByRole('dialog', { name: 'O que entrou no cálculo' })).toBeVisible();
  await expect(painel.getByRole('region', { name: 'Contas do mês' })).toHaveCount(0);
  expect(api.chamadas('POST /api/v1/transacoes/')).toEqual([
    expect.objectContaining({ valor_centavos: 40000, conta: 'conta-cc', data: HOJE }),
  ]);
  await painel.getByRole('button', { name: 'Cancelar' }).first().tap();

  await conferirCard(page, { disponivel: '4\\.420,35', naConta: '4\\.420,35', reservado: '0,00' });
});

test('criar uma receita planejada só muda o fim do mês projetado', async ({ page }) => {
  await abrir(page);
  await conferirCard(page, {
    disponivel: '4\\.420,35',
    naConta: '4\\.820,35',
    reservado: '400,00',
  });
  await expect(linhaDaProjecao(page, /^A receber/)).toContainText(/R\$\s0,00/);
  await expect(linhaDaProjecao(page, /projetado/)).toContainText(/R\$\s4\.420,35/);

  await aba(page, 'Contas').tap();
  await page.getByRole('button', { name: 'Nova conta ou receita fixa' }).tap();
  const nova = page.getByRole('dialog', { name: 'Nova conta ou receita fixa' });
  await nova.getByRole('radio', { name: 'Receita' }).tap();
  await nova.getByLabel('Nome').fill('Freela');
  await nova.getByLabel('Valor previsto').pressSequentially('2500');
  await nova.getByLabel(/todo dia/).fill('30');
  await nova.getByRole('button', { name: /Categoria/ }).tap();
  await page
    .getByRole('dialog', { name: 'Categoria' })
    .getByRole('button', { name: 'Salário' })
    .tap();
  await nova.getByRole('button', { name: /Adicionar/ }).tap();
  await expect(nova).toBeHidden();

  await aba(page, 'Início').tap();
  await conferirCard(page, {
    disponivel: '4\\.420,35',
    naConta: '4\\.820,35',
    reservado: '400,00',
  });
  await expect(linhaDaProjecao(page, /^A receber/)).toContainText(/\+\sR\$\s2\.500,00/);
  await expect(linhaDaProjecao(page, /projetado/)).toContainText(/R\$\s6\.920,35/);
});
