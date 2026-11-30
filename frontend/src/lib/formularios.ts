import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';

/**
 * Leva os erros da API para o formulário: erros de campo vão para o campo (se ele existir no
 * formulário) e o resto vira um erro geral (`root.servidor`).
 */
export function aplicarErrosDaApi<T extends FieldValues>(
  erro: unknown,
  campos: readonly Path<T>[],
  setError: UseFormSetError<T>,
): void {
  if (erro instanceof ErroApi && erro.status === 400) {
    const porCampo = errosDeCampo(erro.dados);
    let algumCampo = false;
    for (const campo of campos) {
      const mensagem = porCampo[campo];
      if (mensagem) {
        setError(campo, { type: 'servidor', message: mensagem });
        algumCampo = true;
      }
    }
    if (algumCampo) return;
  }
  setError('root.servidor', { type: 'servidor', message: mensagemAmigavel(erro) });
}
