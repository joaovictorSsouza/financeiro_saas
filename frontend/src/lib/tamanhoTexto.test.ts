import { describe, expect, it } from 'vitest';

import { formatarCentavos } from './dinheiro';
import { tamanhoPorComprimento } from './tamanhoTexto';

const FAIXAS = [
  [12, 'grande'],
  [15, 'medio'],
] as const;

describe('tamanhoPorComprimento', () => {
  it('usa o maior tamanho em que o texto cabe', () => {
    expect(tamanhoPorComprimento(formatarCentavos(1234567), FAIXAS, 'pequeno')).toBe('grande');
    expect(tamanhoPorComprimento(formatarCentavos(123456789), FAIXAS, 'pequeno')).toBe('medio');
    expect(tamanhoPorComprimento(formatarCentavos(-123456789), FAIXAS, 'pequeno')).toBe('pequeno');
  });
});
