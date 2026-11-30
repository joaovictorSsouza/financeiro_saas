import { screen, within } from '@testing-library/react';

import { apiFalsa, pagina } from '@/test/apiFalsa';
import { CATEGORIAS, ocorrencia, resumo } from '@/test/fixtures';
import { authFalsa, renderizarRotas } from '@/test/utils';

import { Inicio } from './Inicio';

const EVOLUCAO = ['06', '07', '08', '09', '10', '11'].map((m, i) => ({
  mes: `2026-${m}-01`,
  receitas: 850000,
  despesas: 600000 + i * 1000,
  resultado: 0,
}));

function abrir(dadosResumo = resumo()) {
  const api = apiFalsa({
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
  it('mostra o saldo previsto em destaque, com saldo hoje, contas e fatura', async () => {
    const { de } = abrir();
    const destaque = await screen.findByRole('region', { name: 'Saldo previsto no fim do mês' });
    expect(within(destaque).getByText(/^R\$\s3\.070,35$/)).toBeInTheDocument();
    expect(within(destaque).getByText('2 contas a pagar')).toBeInTheDocument();
    expect(within(destaque).getByText(/^R\$\s4\.820,35$/)).toBeInTheDocument();
    expect(within(destaque).getByText(/^−\sR\$\s300$/)).toBeInTheDocument();
    expect(within(destaque).getByText(/^−\sR\$\s1\.450$/)).toBeInTheDocument();
    expect(de('GET /api/v1/dashboard/resumo/')[0]!.query.get('mes')).toBe('2026-11');
    expect(de('GET /api/v1/dashboard/evolucao/')[0]!.query.get('ate')).toBe('2026-11');
    expect(screen.getByText('Bom dia, Ana')).toBeInTheDocument();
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
            total_centavos: 6000,
            percentual: 60,
          },
          {
            categoria: null,
            nome: 'Sem categoria',
            icone: '',
            cor: '',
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
            limite_centavos: 160000,
            restante_centavos: 12000,
            percentual: 92.5,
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

  it('em mês passado mostra o resultado do mês', async () => {
    abrir(resumo({ saldo_previsto_fim_mes: null, receitas_mes: 100000, despesas_mes: 40000 }));
    const destaque = await screen.findByRole('region', { name: 'Resultado do mês' });
    expect(within(destaque).getByText(/^\+\sR\$\s600,00$/)).toBeInTheDocument();
  });
});
