import type { Conta } from '@/api/consultas';

import {
  contaPadrao,
  faturaDoCartao,
  gravarUltimaConta,
  limiteDisponivel,
  saldoDoCartao,
} from './contas';

function conta(parcial: Partial<Conta>): Conta {
  return {
    id: 'x',
    criado_em: '',
    atualizado_em: '',
    nome: 'Conta',
    tipo: 'corrente',
    saldo_centavos: 0,
    data_ancora: null,
    limite_centavos: null,
    ativa: true,
    manual: true,
    conexao_pluggy: null,
    pluggy_account_id: '',
    ...parcial,
  };
}

describe('cartão de crédito manual', () => {
  it('fatura é o oposto do saldo negativo', () => {
    expect(faturaDoCartao(-145000)).toBe(145000);
    expect(faturaDoCartao(0)).toBe(0);
    expect(faturaDoCartao(5000)).toBe(0);
  });

  it('saldo inicial a partir da fatura informada', () => {
    expect(saldoDoCartao(145000)).toBe(-145000);
    expect(saldoDoCartao(0)).toBe(0);
  });

  it('limite disponível', () => {
    expect(limiteDisponivel(conta({ limite_centavos: 600000, saldo_centavos: -145000 }))).toBe(
      455000,
    );
    expect(limiteDisponivel(conta({ limite_centavos: null }))).toBeNull();
  });
});

describe('contaPadrao', () => {
  const contas = [
    conta({ id: 'cartao', tipo: 'cartao_credito' }),
    conta({ id: 'corrente' }),
    conta({ id: 'antiga', ativa: false }),
  ];

  it('prefere a última usada', () => {
    gravarUltimaConta('cartao');
    expect(contaPadrao(contas)).toBe('cartao');
  });

  it('ignora a última usada se foi desativada; cai na primeira que não é cartão', () => {
    gravarUltimaConta('antiga');
    expect(contaPadrao(contas)).toBe('corrente');
  });

  it('sem contas ativas', () => {
    expect(contaPadrao([conta({ ativa: false })])).toBeUndefined();
  });
});
