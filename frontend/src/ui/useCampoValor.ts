import { useState, type ChangeEvent } from 'react';

import { centavosParaCampo, lerValor, mascararValor } from '@/lib/dinheiro';

const SINAL = /^\s*[-−]/;

/**
 * Estado de um campo de valor em reais: o texto mascarado que o usuário vê e os centavos
 * inteiros entregues ao formulário. Com `permitirNegativo`, um "-" no início vale.
 */
export function useCampoValor(
  valor: number | null,
  aoMudar: (centavos: number | null) => void,
  permitirNegativo = false,
) {
  const paraTexto = (c: number | null) =>
    c === null ? '' : `${c < 0 ? '-' : ''}${centavosParaCampo(Math.abs(c))}`;
  const [texto, setTexto] = useState(() => paraTexto(valor));
  const [ultimoValor, setUltimoValor] = useState(valor);

  const ler = (t: string): number | null => {
    const negativo = permitirNegativo && SINAL.test(t);
    const centavos = lerValor(t.replace(SINAL, ''));
    return centavos === null ? null : negativo ? -centavos : centavos;
  };

  // O valor mudou por fora (ex.: formulário resetado): reflete no texto.
  if (valor !== ultimoValor) {
    setUltimoValor(valor);
    if (valor !== ler(texto)) setTexto(paraTexto(valor));
  }

  const onChange = (evento: ChangeEvent<HTMLInputElement>) => {
    const bruto = evento.target.value;
    const negativo = permitirNegativo && SINAL.test(bruto);
    const mascarado = mascararValor(bruto.replace(SINAL, ''));
    const novoTexto = negativo ? `-${mascarado}` : mascarado;
    const centavos = ler(novoTexto);
    setTexto(novoTexto);
    setUltimoValor(centavos);
    aoMudar(centavos);
  };

  return { texto, onChange };
}
