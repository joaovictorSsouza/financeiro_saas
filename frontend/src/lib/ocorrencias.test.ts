import type { Ocorrencia } from '@/api/consultas';

import { resumirContasDoMes } from './ocorrencias';

const o = (
  nome: string,
  valor: number,
  vencimento: string,
  status: Ocorrencia['status'],
  tipo = 'conta',
  paga_em: string | null = null,
) => ({ id: nome, nome, valor_centavos: valor, vencimento, status, tipo, paga_em }) as Ocorrencia;

describe('resumirContasDoMes', () => {
  const resumo = resumirContasDoMes([
    o('Luz', 18000, '2026-11-30', 'prevista'),
    o('Internet', 12000, '2026-11-28', 'prevista'),
    o('Água', 9000, '2026-11-10', 'atrasada'),
    o('Aluguel', 180000, '2026-11-05', 'paga', 'conta', '2026-11-05'),
    o('Condomínio', 38000, '2026-11-10', 'paga', 'conta', '2026-11-09'),
    o('Salário', 850000, '2026-11-05', 'paga', 'receita', '2026-11-05'),
  ]);

  it('separa a pagar (atrasadas primeiro), pagas e receitas', () => {
    expect(resumo.aPagar.map((x) => x.nome)).toEqual(['Água', 'Internet', 'Luz']);
    expect(resumo.pagas.map((x) => x.nome)).toEqual(['Condomínio', 'Aluguel']);
    expect(resumo.receitas.map((x) => x.nome)).toEqual(['Salário']);
  });

  it('totaliza só as contas (receitas fora), em centavos', () => {
    expect(resumo.quantidade).toBe(5);
    expect(resumo.totalCentavos).toBe(257000);
    expect(resumo.pagoCentavos).toBe(218000);
    expect(resumo.aPagarCentavos).toBe(39000);
    expect(resumo.percentualPago).toBe(85);
    expect(resumo.atrasadas).toBe(1);
  });

  it('mês sem contas', () => {
    const vazio = resumirContasDoMes([]);
    expect(vazio.percentualPago).toBe(0);
    expect(vazio.aPagar).toEqual([]);
  });
});
