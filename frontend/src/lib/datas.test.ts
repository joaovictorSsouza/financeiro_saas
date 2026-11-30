import {
  dataCurta,
  diaMes,
  diasEntre,
  hojeISO,
  lerData,
  paraISO,
  prazoVencimento,
  rotuloDia,
  saudacao,
} from './datas';

describe('datas', () => {
  it('lê AAAA-MM-DD como data local (sem deslocar o dia)', () => {
    const d = lerData('2026-11-27');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(10);
    expect(d.getDate()).toBe(27);
  });

  it('recusa datas inválidas', () => {
    expect(() => lerData('2026-02-30')).toThrow(RangeError);
    expect(() => lerData('27/11/2026')).toThrow(RangeError);
  });

  it('converte para ISO no fuso local', () => {
    expect(paraISO(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(hojeISO(new Date(2026, 10, 27, 0, 1))).toBe('2026-11-27');
  });

  it('dias entre datas, atravessando meses e anos', () => {
    expect(diasEntre('2026-11-27', '2026-11-28')).toBe(1);
    expect(diasEntre('2026-11-28', '2026-11-27')).toBe(-1);
    expect(diasEntre('2026-12-30', '2027-01-02')).toBe(3);
    expect(diasEntre('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('formatos curtos', () => {
    expect(dataCurta('2026-11-05')).toBe('5 nov');
    expect(diaMes('2026-11-05')).toBe('05/11');
  });

  it('rótulo do dia', () => {
    const hoje = '2026-11-27';
    expect(rotuloDia('2026-11-27', hoje)).toBe('Hoje, 27 nov');
    expect(rotuloDia('2026-11-26', hoje)).toBe('Ontem, 26 nov');
    expect(rotuloDia('2026-11-25', hoje)).toBe('25 nov');
    expect(rotuloDia('2025-12-31', hoje)).toBe('31 dez 2025');
  });

  it('prazo de vencimento', () => {
    const hoje = '2026-11-27';
    expect(prazoVencimento('2026-11-24', hoje)).toBe('venceu há 3 dias');
    expect(prazoVencimento('2026-11-26', hoje)).toBe('venceu ontem');
    expect(prazoVencimento('2026-11-27', hoje)).toBe('vence hoje');
    expect(prazoVencimento('2026-11-28', hoje)).toBe('vence amanhã');
    expect(prazoVencimento('2026-11-30', hoje)).toBe('em 3 dias');
  });

  it('saudação pela hora', () => {
    expect(saudacao(new Date(2026, 10, 27, 8))).toBe('Bom dia');
    expect(saudacao(new Date(2026, 10, 27, 14))).toBe('Boa tarde');
    expect(saudacao(new Date(2026, 10, 27, 21))).toBe('Boa noite');
  });
});
