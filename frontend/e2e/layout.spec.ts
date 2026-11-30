import { expect, test, type Page } from '@playwright/test';

import { DESCRICAO_LONGA, HOJE, instalarApiFalsa } from './apiFalsa';

/**
 * Layout travado, como num app nativo: nada mais largo que a tela, o documento nunca rola
 * (só a área de conteúdo de cada tela) e a barra inferior não sai do lugar.
 */

let api: Awaited<ReturnType<typeof instalarApiFalsa>> | undefined;

test.afterEach(() => {
  expect(api?.desconhecidas ?? [], 'o app chamou rotas que a API falsa não conhece').toEqual([]);
});

async function abrir(page: Page, caminho: string, { longos }: { longos: boolean }) {
  await page.clock.setFixedTime(new Date(`${HOJE}T10:00:00-03:00`));
  api = await instalarApiFalsa(page, { longos });
  await page.goto(caminho);
}

/**
 * Tudo o que passa da largura da tela: o documento, os containers de rolagem
 * (`data-rolagem`) e qualquer elemento visível fora da tela que não esteja recortado por um
 * container com overflow próprio (o `truncate` e a faixa de chips que rola de lado).
 */
async function estourosDeLargura(page: Page) {
  return page.evaluate(() => {
    const largura = document.documentElement.clientWidth;
    const problemas: string[] = [];
    const descrever = (el: Element) =>
      `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.')} "${el.textContent.trim().slice(0, 40)}"`;

    const doc = document.documentElement;
    if (doc.scrollWidth > largura) {
      problemas.push(`documento: scrollWidth ${String(doc.scrollWidth)} > ${String(largura)}`);
    }
    for (const el of document.querySelectorAll('[data-rolagem]')) {
      if (el.scrollWidth > el.clientWidth) {
        problemas.push(
          `rolagem ${descrever(el)}: scrollWidth ${String(el.scrollWidth)} > ${String(el.clientWidth)}`,
        );
      }
    }
    const recortado = (el: Element) => {
      for (let pai = el.parentElement; pai && pai !== document.body; pai = pai.parentElement) {
        if (pai.hasAttribute('data-rolagem')) return false;
        if (getComputedStyle(pai).overflowX !== 'visible') return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if ((r.right > largura + 0.5 || r.left < -0.5) && !recortado(el)) {
        problemas.push(
          `${descrever(el)}: de ${String(Math.round(r.left))} a ${String(Math.round(r.right))}`,
        );
      }
    }
    return problemas;
  });
}

/** Rola até o fim tudo o que der: a área de conteúdo, a janela e o documento. */
async function rolarAteOFim(page: Page) {
  return page.evaluate(() => {
    const rolagens = [...document.querySelectorAll<HTMLElement>('main[data-rolagem]')];
    for (const el of rolagens) el.scrollTop = el.scrollHeight;
    window.scrollTo(0, document.documentElement.scrollHeight);
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    document.body.scrollTop = document.body.scrollHeight;
    return {
      janela: window.scrollY,
      rolagens: rolagens.map((el) => ({
        rolou: el.scrollTop,
        cabe: el.scrollHeight <= el.clientHeight,
      })),
    };
  });
}

type Tela = {
  nome: string;
  caminho: string;
  titulo: string | RegExp;
  /** Elemento fixo embaixo que não pode se mexer. */
  rodape: (page: Page) => ReturnType<Page['getByRole']>;
  preencher?: (page: Page) => Promise<void>;
  /** A tela ainda não tem conteúdo que passe da altura (ex.: Análises, "em breve"). */
  curta?: boolean;
};

const barra = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

const TELAS: Tela[] = [
  { nome: 'Início', caminho: '/', titulo: /Ajustes/, rodape: barra },
  { nome: 'Transações', caminho: '/transacoes', titulo: 'Transações', rodape: barra },
  { nome: 'Contas do mês', caminho: '/contas', titulo: 'Contas do mês', rodape: barra },
  {
    nome: 'Lançamento',
    caminho: '/lancamento',
    titulo: 'Novo lançamento',
    rodape: (page) => page.getByRole('button', { name: /^Salvar/ }),
    preencher: async (page) => {
      await page.getByLabel('Valor', { exact: true }).pressSequentially('1234567,89');
      await page.getByLabel('Descrição').fill(DESCRICAO_LONGA);
    },
  },
  { nome: 'Minhas contas', caminho: '/ajustes/contas', titulo: 'Minhas contas', rodape: barra },
  { nome: 'Ajustes', caminho: '/ajustes', titulo: 'Ajustes', rodape: barra, curta: true },
  { nome: 'Categorias', caminho: '/ajustes/categorias', titulo: 'Categorias', rodape: barra },
  { nome: 'Regras', caminho: '/ajustes/regras', titulo: 'Regras', rodape: barra },
  { nome: 'Orçamentos', caminho: '/ajustes/orcamentos', titulo: 'Orçamentos', rodape: barra },
  { nome: 'Análises', caminho: '/analises', titulo: 'Análises', rodape: barra },
];

test('os dados longos têm o tamanho combinado', () => {
  expect(DESCRICAO_LONGA).toHaveLength(80);
});

for (const longos of [false, true]) {
  for (const tela of TELAS) {
    test(`${tela.nome}${longos ? ' com textos e valores longos' : ''}: largura e barra travadas`, async ({
      page,
    }) => {
      await abrir(page, tela.caminho, { longos });
      const titulo =
        typeof tela.titulo === 'string'
          ? page.getByRole('heading', { name: tela.titulo })
          : page.getByRole('link', { name: tela.titulo });
      await expect(titulo).toBeVisible();
      await page.waitForLoadState('networkidle');
      await tela.preencher?.(page);
      if (longos && tela.caminho === '/') {
        await expect(page.getByText(/^−\sR\$\s1\.234\.567,89$/).first()).toBeVisible();
      }

      expect(await estourosDeLargura(page)).toEqual([]);

      const rodape = tela.rodape(page);
      await expect(rodape).toBeInViewport({ ratio: 1 });
      const antes = await rodape.boundingBox();
      const rolagem = await rolarAteOFim(page);

      // O documento nunca rola; só a área de conteúdo.
      expect(rolagem.janela).toBe(0);
      expect(rolagem.rolagens).toHaveLength(1);
      if (longos && !tela.curta) expect(rolagem.rolagens[0]).toMatchObject({ cabe: false });
      if (rolagem.rolagens[0]?.cabe === false) {
        expect(rolagem.rolagens[0].rolou).toBeGreaterThan(0);
      }

      await expect(rodape).toBeInViewport({ ratio: 1 });
      expect(await rodape.boundingBox()).toEqual(antes);
      expect(await estourosDeLargura(page)).toEqual([]);
    });
  }
}

test('painel aberto: o fundo não rola e a rolagem do painel não vaza', async ({ page }) => {
  await abrir(page, '/transacoes', { longos: true });
  const conteudo = page.locator('main[data-rolagem]');
  await page.waitForLoadState('networkidle');
  await conteudo.evaluate((el) => (el.scrollTop = 300));
  expect(await conteudo.evaluate((el) => el.scrollTop)).toBe(300);

  await page
    .getByRole('button', { name: /Editar$/ })
    .nth(6)
    // O tap() do Playwright rola até o elemento; aqui o fundo precisa ficar onde está.
    .dispatchEvent('click');
  const painel = page.getByRole('dialog', { name: 'Editar transação' });
  await expect(painel).toBeVisible();
  expect(await conteudo.evaluate((el) => el.scrollTop)).toBe(300);

  // Com o painel aberto, a área de conteúdo do fundo fica sem rolagem.
  expect(await conteudo.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
  expect(await painel.evaluate((el) => getComputedStyle(el).overscrollBehaviorY)).toBe('contain');

  // O WebKit móvel do Playwright não simula o arrasto (nem a roda do mouse): o que garante
  // que nada vaza é o CSS conferido acima. Aqui, rolar o painel até o fim não mexe no fundo.
  await painel.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await painel.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(0);
  expect(await conteudo.evaluate((el) => el.scrollTop)).toBe(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await estourosDeLargura(page)).toEqual([]);

  await painel.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(painel).toBeHidden();
  // Fechou: a rolagem volta e a posição foi mantida.
  expect(await conteudo.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  expect(await conteudo.evaluate((el) => el.scrollTop)).toBe(300);
});

test('painéis com textos e valores longos não passam da largura', async ({ page }) => {
  const conferir = async (nome: string) => {
    const painel = page.getByRole('dialog', { name: nome });
    await expect(painel).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await estourosDeLargura(page), nome).toEqual([]);
    await painel.getByRole('button', { name: 'Cancelar' }).first().tap();
    await expect(painel).toBeHidden();
  };

  await abrir(page, '/', { longos: true });
  await page.getByRole('button', { name: /Ver o que entrou no cálculo/ }).tap();
  await conferir('O que entra no fim de novembro');

  await page.goto('/contas');
  // O marcador ("Marcar ... como paga") também abre um painel.
  await page
    .getByRole('button', { name: /^Marcar Pix para.* como paga$/ })
    .first()
    .tap();
  await conferir('Marcar como paga');
  await page
    .getByRole('button', { name: /^Pix para/ })
    .first()
    .tap();
  await conferir('Editar');

  await page.goto('/ajustes/contas');
  await page
    .getByRole('button', { name: new RegExp(DESCRICAO_LONGA.slice(0, 20)) })
    .first()
    .tap();
  await conferir('Editar conta');

  await page.goto('/ajustes/categorias');
  await page
    .getByRole('button', { name: new RegExp(DESCRICAO_LONGA.slice(0, 20)) })
    .first()
    .tap();
  await conferir('Editar categoria');

  await page.goto('/analises');
  await page
    .getByRole('button', { name: new RegExp(`^${DESCRICAO_LONGA.slice(0, 20)}`) })
    .first()
    .tap();
  await conferir(`Evolução de ${DESCRICAO_LONGA}`);
  await page.getByRole('button', { name: 'Transformar em conta fixa' }).first().tap();
  await conferir('Nova conta fixa');

  await page.goto('/ajustes/regras');
  await page
    .getByRole('button', { name: /Contém/ })
    .first()
    .tap();
  await conferir('Editar regra');

  await page.goto('/ajustes/orcamentos');
  await page
    .getByRole('button', { name: new RegExp(DESCRICAO_LONGA.slice(0, 20)) })
    .first()
    .tap();
  await conferir('Editar orçamento');
});

test('zoom desligado: viewport e toque', async ({ page }) => {
  await abrir(page, '/', { longos: false });
  const viewport = await page.locator('meta[name=viewport]').getAttribute('content');
  expect(viewport).toContain('maximum-scale=1');
  expect(viewport).toContain('user-scalable=no');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe(
    'manipulation',
  );
  // O gesto de pinça do Safari (gesturestart) é cancelado.
  const cancelado = await page.evaluate(() => {
    const evento = new Event('gesturestart', { cancelable: true });
    document.dispatchEvent(evento);
    return evento.defaultPrevented;
  });
  expect(cancelado).toBe(true);
});
