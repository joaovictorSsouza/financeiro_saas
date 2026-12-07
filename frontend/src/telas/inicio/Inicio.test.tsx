import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { FimDoMes } from '@/api/consultas';
import { apiFalsa, pagina } from '@/test/apiFalsa';
import {
  CATEGORIAS,
  CONTAS,
  conta,
  detalhamento,
  ocorrencia,
  posicao,
  resumo,
} from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Inicio } from './Inicio';

const EVOLUCAO = ['06', '07', '08', '09', '10', '11'].map((m, i) => ({
  mes: `2026-${m}-01`,
  receitas: 850000,
  despesas: 600000 + i * 1000,
  resultado: 0,
}));

const FIM_DO_MES: FimDoMes = {
  detalhamento: detalhamento({ atrasadas_contas: 8000, saldo_fim: 290735 - 8000 }),
  posicao: posicao({
    comprometido: { contas_do_mes: 15000, atrasadas: 8000, gastos_futuros: 25000, faturas: 145000 },
  }),
  agendadas: [
    {
      transacao: 't-ag',
      data: '2026-11-29',
      descricao: 'Mercado',
      valor_centavos: 25000,
      tipo: 'saida',
      conta: 'conta-cc',
      ignorada: false,
      transferencia: false,
      grupo: 'gastos_futuros',
    },
  ],
  ocorrencias: [
    {
      ocorrencia: 'oc-agua',
      nome: 'Água',
      tipo: 'conta',
      mes_referencia: '2026-10-01',
      vencimento: '2026-10-12',
      valor_centavos: 8000,
      atrasada_de_mes_anterior: true,
      grupo: 'atrasadas',
    },
    {
      ocorrencia: 'oc-luz',
      nome: 'Luz',
      tipo: 'conta',
      mes_referencia: '2026-11-01',
      vencimento: '2026-11-30',
      valor_centavos: 15000,
      atrasada_de_mes_anterior: false,
      grupo: 'contas_do_mes',
    },
  ],
  faturas: [
    {
      conta: 'conta-cartao',
      nome: 'Nubank',
      fechamento: '2026-11-18',
      vencimento: '2026-11-28',
      valor_centavos: 145000,
      fechada: true,
      dias_configurados: true,
    },
  ],
};

function abrir(dadosResumo = resumo(), mes?: string, contas = CONTAS) {
  if (mes) sessionStorage.setItem('financeiro.mes', mes);
  const api = apiFalsa({
    'GET /api/v1/dashboard/fim-do-mes/': () => FIM_DO_MES,
    'GET /api/v1/contas/': () => pagina(contas),
    'GET /api/v1/contas/:id/fatura/': () => ({
      conta: 'conta-cartao',
      fechamento: '2026-11-18',
      vencimento: '2026-11-28',
      valor_centavos: 145000,
      fechada: true,
      dias_configurados: true,
    }),
    'POST /api/v1/transferencias/': ({ corpo }) => {
      const { data } = corpo as { data: string };
      return { saida: { data }, entrada: { data } };
    },
    'GET /api/v1/me/': () => ({ id: 'u', email: 'eu@exemplo.com', nome: 'Ana Souza' }),
    'GET /api/v1/dashboard/resumo/': () => dadosResumo,
    'GET /api/v1/dashboard/evolucao/': () => EVOLUCAO,
    'GET /api/v1/ocorrencias/': () =>
      pagina([
        ocorrencia({ id: 'a', nome: 'Internet' }),
        ocorrencia({ id: 'b', nome: 'Luz' }),
        ocorrencia({ id: 'c', nome: 'Aluguel', status: 'paga' }),
        ocorrencia({ id: 'd', nome: 'Salário', tipo: 'receita' }),
      ]),
    'GET /api/v1/categorias/': () => pagina(CATEGORIAS),
  });
  renderizarRotas([{ path: '/', element: <Inicio /> }], {
    auth: authFalsa({ estado: 'autenticado' }),
  });
  return api;
}

describe('Dashboard', () => {
  it('card principal: disponível, na conta hoje e já reservado', async () => {
    const { de } = abrir();
    const card = await screen.findByRole('region', { name: 'Disponível' });
    // O disponível e o fim projetado (nada a receber).
    expect(within(card).getAllByText(/^R\$\s2\.907,35$/)).toHaveLength(2);
    expect(within(card).getByText(/Na conta hoje:/)).toHaveTextContent(
      /Na conta hoje:\sR\$\s4\.820,35\s·\sJá reservado:\sR\$\s1\.913,00/,
    );
    expect(within(card).getByText(/R\$\s1\.913 a pagar/)).toBeInTheDocument();
    const projecao = within(card).getByLabelText('Projeção');
    const linha = (rotulo: string | RegExp) => within(projecao).getByText(rotulo).closest('div')!;
    expect(linha('A receber')).toHaveTextContent(/R\$\s0,00/);
    expect(linha(/Fim de novembro projetado/)).toHaveTextContent(/R\$\s2\.907,35/);
    expect(within(card).queryByRole('alert')).not.toBeInTheDocument();
    expect(de('GET /api/v1/ocorrencias/')).toHaveLength(0); // o selo vem do resumo
    expect(de('GET /api/v1/dashboard/resumo/')[0]!.query.get('mes')).toBe('2026-11');
    expect(de('GET /api/v1/dashboard/evolucao/')[0]!.query.get('ate')).toBe('2026-11');
    expect(screen.getByText('Bom dia, Ana')).toBeInTheDocument();
  });

  it('disponível negativo: em vermelho, com quanto falta', async () => {
    abrir(resumo({ posicao: posicao({ saldo_atual: 5 }) }));
    const card = await screen.findByRole('region', { name: 'Disponível' });
    expect(card).toHaveClass('bg-despesa');
    expect(within(card).getAllByText(/^−\sR\$\s1\.912,95$/)).toHaveLength(2);
    expect(within(card).getByRole('alert')).toHaveTextContent(
      /Faltam R\$\s1\.912,95 para cobrir o que você já vai pagar/,
    );
  });

  it('sem conta onde fica o dinheiro: mensagem e atalho para cadastrar', async () => {
    abrir(resumo(), undefined, [conta({ id: 'so-cartao', nome: 'Visa', tipo: 'cartao_credito' })]);
    const texto = await screen.findByText(/Cadastre a conta onde fica o seu dinheiro/);
    const card = texto.closest('section')!;
    expect(card).toHaveAccessibleName('Disponível');
    expect(
      within(card).getByRole('link', { name: 'Cadastrar conta e informar o saldo' }),
    ).toHaveAttribute('href', '/ajustes/contas');
  });

  it('mês futuro: fim projetado a partir do início, sem disponível', async () => {
    abrir(
      resumo({
        mes: '2026-12-01',
        posicao: posicao({ mes: '2026-12-01', tipo: 'futuro', a_receber: 250000 }),
      }),
      '2026-12',
    );
    const card = await screen.findByRole('region', { name: 'Fim de dezembro projetado' });
    const detalhe = within(card).getByLabelText('Detalhamento');
    const linha = (rotulo: string) => within(detalhe).getByText(rotulo).closest('div')!;
    expect(linha('Saldo no início do mês (previsto)')).toHaveTextContent(/R\$\s4\.010,35/);
    expect(linha('A receber')).toHaveTextContent(/\+\sR\$\s2\.500,00/);
    expect(linha('Já reservado')).toHaveTextContent(/−\sR\$\s1\.913,00/);
    expect(linha('Fim do mês projetado')).toHaveTextContent(/R\$\s4\.597,35/);
    expect(screen.queryByRole('region', { name: 'Disponível' })).not.toBeInTheDocument();
  });

  it('receitas × despesas com comparação ao mês anterior', async () => {
    abrir();
    expect(await screen.findByText('igual a outubro')).toBeInTheDocument();
    expect(screen.getByText('8% menos que outubro')).toBeInTheDocument();
  });

  it('gastos por categoria levam às transações filtradas', async () => {
    abrir(
      resumo({
        despesas_mes: 10000,
        gastos_por_categoria: [
          {
            categoria: 'cat-mor',
            nome: 'Moradia',
            icone: '',
            cor: '',
            realizado_centavos: 6000,
            previsto_centavos: 0,
            total_centavos: 6000,
            percentual: 60,
          },
          {
            categoria: null,
            nome: 'Sem categoria',
            icone: '',
            cor: '',
            realizado_centavos: 4000,
            previsto_centavos: 0,
            total_centavos: 4000,
            percentual: 40,
          },
        ],
      }),
    );
    expect(await screen.findByRole('link', { name: /Moradia.*60%/ })).toHaveAttribute(
      'href',
      '/transacoes?categoria=cat-mor',
    );
    expect(screen.getByRole('link', { name: /Sem categoria.*40%/ })).toHaveAttribute(
      'href',
      '/transacoes?sem_categoria=1',
    );
    expect(screen.getByRole('img', { name: /Gastos por categoria/ })).toBeInTheDocument();
  });

  it('gastos previstos: card de despesas, rosca e legenda', async () => {
    abrir(
      resumo({
        despesas_mes: 30000,
        despesas_previstas: 70000,
        gastos_por_categoria: [
          {
            categoria: 'cat-mor',
            nome: 'Moradia',
            icone: '',
            cor: '',
            realizado_centavos: 0,
            previsto_centavos: 60000,
            total_centavos: 60000,
            percentual: 60,
          },
          {
            categoria: 'cat-ali',
            nome: 'Alimentação',
            icone: '',
            cor: '',
            realizado_centavos: 30000,
            previsto_centavos: 10000,
            total_centavos: 40000,
            percentual: 40,
          },
        ],
      }),
    );
    expect(
      await screen.findByText(
        (_, el) => el?.tagName === 'SPAN' && /^gasto \+ R\$\s700 previsto$/.test(el.textContent),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Moradia: R\$\s600,00, 60%, R\$\s600,00 previsto/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Alimentação: R\$\s400,00, 40%, R\$\s100,00 previsto/ }),
    ).toBeInTheDocument();
    const rosca = screen.getByRole('img', { name: /Gastos por categoria/ });
    const centro = within(rosca.parentElement!);
    expect(centro.getByText('gasto + previsto')).toBeInTheDocument();
    expect(centro.getByText(/R\$\s1\.000/)).toBeInTheDocument();
    // Moradia só previsto (1 arco claro); Alimentação realizado + previsto (cheio + claro).
    expect(rosca.querySelectorAll('circle[data-previsto]')).toHaveLength(2);
  });

  it('sem previsto (mês passado): só o realizado', async () => {
    abrir(
      resumo({
        despesas_mes: 10000,
        despesas_previstas: 0,
        gastos_por_categoria: [
          {
            categoria: 'cat-mor',
            nome: 'Moradia',
            icone: '',
            cor: '',
            realizado_centavos: 10000,
            previsto_centavos: 0,
            total_centavos: 10000,
            percentual: 100,
          },
        ],
      }),
    );
    expect(await screen.findByText('gasto')).toBeInTheDocument();
    expect(screen.queryByText(/R\$.*previsto/)).not.toBeInTheDocument();
    const rosca = screen.getByRole('img', { name: /Gastos por categoria/ });
    expect(rosca.querySelectorAll('circle[data-previsto]')).toHaveLength(0);
  });

  it('orçamento com previsto: barra clara e "pode estourar"', async () => {
    const orcamento = {
      orcamento: 'b1',
      categoria: 'cat-ali',
      nome: 'Alimentação',
      gasto_centavos: 70000,
      previsto_centavos: 40000,
      limite_centavos: 100000,
      restante_centavos: 30000,
      percentual: 70,
      percentual_com_previsto: 110,
      pode_estourar: true,
      faixa: 'normal' as const,
    };
    abrir(
      resumo({
        orcamentos: [
          orcamento,
          {
            ...orcamento,
            orcamento: 'b2',
            categoria: 'cat-mor',
            nome: 'Moradia',
            gasto_centavos: 120000,
            previsto_centavos: 10000,
            restante_centavos: -20000,
            percentual: 120,
            percentual_com_previsto: 130,
            faixa: 'estourado',
          },
        ],
      }),
    );
    const barra = await screen.findByRole('progressbar', { name: 'Orçamento de Alimentação' });
    expect(barra).toHaveAttribute('aria-valuenow', '70');
    expect(barra).toHaveAttribute('aria-valuetext', '70%, 110% com o previsto');
    expect(barra.querySelector('[data-previsto]')).toHaveStyle({ width: '30%' });
    // Já estourado: não repete "pode estourar".
    expect(screen.getAllByText('pode estourar')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Alimentação.*pode estourar/ })).toBeInTheDocument();
  });

  it('esconde alertas da Pluggy e mostra os demais', async () => {
    abrir(
      resumo({
        alertas: [
          {
            tipo: 'fatura_nao_ignorada',
            mensagem: 'Possível pagamento de fatura',
            transacao: 't9',
          },
          {
            tipo: 'conexao_com_problema',
            mensagem: 'Conexão com o Itaú com problema',
            transacao: null,
          },
        ],
      }),
    );
    expect(
      await screen.findByRole('link', { name: 'Possível pagamento de fatura' }),
    ).toHaveAttribute('href', '/transacoes?editar=t9');
    expect(screen.queryByText(/Conexão com o Itaú/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sincronizado/)).not.toBeInTheDocument();
  });

  it('próximas contas, orçamentos, 6 meses e maiores gastos', async () => {
    abrir(
      resumo({
        proximas_contas: [
          {
            ocorrencia: 'o1',
            nome: 'Internet',
            vencimento: '2026-11-28',
            valor_centavos: 12000,
            categoria: 'cat-mor',
          },
        ],
        orcamentos: [
          {
            orcamento: 'b1',
            categoria: 'cat-ali',
            nome: 'Alimentação',
            gasto_centavos: 148000,
            previsto_centavos: 0,
            limite_centavos: 160000,
            restante_centavos: 12000,
            percentual: 92.5,
            percentual_com_previsto: 92.5,
            pode_estourar: false,
            faixa: 'alerta',
          },
        ],
        maiores_gastos: [
          {
            transacao: 't1',
            data: '2026-11-05',
            descricao: 'Aluguel',
            valor_centavos: 180000,
            categoria: 'cat-mor',
            categoria_nome: 'Moradia',
            conta: 'conta-cc',
          },
        ],
      }),
    );
    expect(await screen.findByText('vence amanhã')).toHaveClass('text-despesa');
    expect(screen.getByRole('progressbar', { name: 'Orçamento de Alimentação' })).toHaveAttribute(
      'aria-valuenow',
      '93',
    );
    expect(
      screen.getByRole('list', { name: 'Receitas e despesas dos últimos meses' }).children,
    ).toHaveLength(6);
    expect(screen.getByRole('link', { name: /Aluguel.*Moradia · 05\/11/ })).toHaveAttribute(
      'href',
      '/transacoes?editar=t1',
    );
  });

  it('"Tudo pago" só quando não há nada a pagar até o fim do mês', async () => {
    abrir(
      resumo({
        posicao: posicao({
          comprometido: { contas_do_mes: 0, atrasadas: 0, gastos_futuros: 0, faturas: 0 },
        }),
      }),
    );
    const card = await screen.findByRole('region', { name: 'Disponível' });
    expect(within(card).getByText('Tudo pago')).toBeInTheDocument();
  });

  it('em mês passado mostra o saldo real no fim do mês', async () => {
    abrir(
      resumo({
        mes: '2026-10-01',
        saldo_previsto_fim_mes: 360000,
        fim_do_mes: detalhamento({
          mes: '2026-10-01',
          tipo: 'real',
          saldo_fim: 360000,
          a_pagar: 0,
        }),
        posicao: posicao({ mes: '2026-10-01', tipo: 'passado', fim_do_mes_projetado: 360000 }),
      }),
      '2026-10',
    );
    const card = await screen.findByRole('region', { name: 'Quanto sobrou no fim de outubro' });
    expect(within(card).getByText('Saldo real')).toBeInTheDocument();
    expect(within(card).queryByText(/Na conta hoje/)).not.toBeInTheDocument();
    expect(within(card).getByText('Saldo no fim do mês').closest('div')).toHaveTextContent(
      /R\$\s3\.600,00/,
    );
  });

  it('um toque abre o que entrou no cálculo, agrupado, com "Pagar" na fatura', async () => {
    const { de } = abrir();
    await userEvent.click(
      await screen.findByRole('button', { name: /Disponível: R\$\s2\.907,35.*cálculo/ }),
    );
    const naConta = await screen.findByRole('region', { name: 'Na conta hoje' });
    expect(within(naConta).getByText('Itaú')).toBeInTheDocument();
    expect(within(naConta).getByRole('button', { name: 'Ajustar' })).toBeInTheDocument();
    const atrasadas = screen.getByRole('region', { name: 'Atrasadas de meses anteriores' });
    expect(within(atrasadas).getByText('Água')).toBeInTheDocument();
    // O total da seção e o item.
    expect(within(atrasadas).getAllByText(/−\sR\$\s80,00/)).toHaveLength(2);
    expect(
      within(screen.getByRole('region', { name: 'Gastos agendados' })).getByText('Mercado'),
    ).toBeInTheDocument();
    const contasDoMes = screen.getByRole('region', { name: 'Contas do mês' });
    expect(within(contasDoMes).getByText('Luz')).toBeInTheDocument();
    expect(
      within(contasDoMes).getByRole('button', { name: 'Marcar como paga' }),
    ).toBeInTheDocument();
    const resultado = screen.getByLabelText('Resultado');
    expect(within(resultado).getByText('Disponível').closest('div')).toHaveTextContent(
      /R\$\s2\.890,35/,
    );
    const faturas = screen.getByRole('region', { name: 'Faturas do cartão' });
    expect(within(faturas).getByText('vence 28 nov')).toBeInTheDocument();
    expect(de('GET /api/v1/dashboard/fim-do-mes/')[0]!.query.get('mes')).toBe('2026-11');

    await userEvent.click(within(faturas).getByRole('button', { name: 'Pagar' }));
    expect(await screen.findByText(/vence em 28 nov: R\$\s1\.450,00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pagar fatura' }));
    await waitFor(() => expect(de('POST /api/v1/transferencias/')).toHaveLength(1));
    expect(de('POST /api/v1/transferencias/')[0]!.corpo).toEqual({
      origem: 'conta-cc',
      destino: 'conta-cartao',
      valor_centavos: 145000,
      data: '2026-11-27',
    });
  });

  it('a faixa mostra o fim dos próximos 3 meses e leva ao mês', async () => {
    const { de } = abrir();
    const faixa = await screen.findByRole('region', { name: 'Próximos meses' });
    const botoes = within(faixa).getAllByRole('button');
    expect(botoes.map((b) => b.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Fim de dezembro: R\$\s5\.120,35$/),
      expect.stringMatching(/^Fim de janeiro: R\$\s4\.010,00$/),
      expect.stringMatching(/^Fim de fevereiro: R\$\s3\.805,00$/),
    ]);
    await userEvent.click(botoes[0]!);
    await waitFor(() =>
      expect(de('GET /api/v1/dashboard/resumo/').at(-1)!.query.get('mes')).toBe('2026-12'),
    );
  });
});
