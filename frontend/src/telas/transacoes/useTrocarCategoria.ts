import type { Esquemas } from '@/api/cliente';
import { mensagemAmigavel } from '@/api/erros';
import { useCriarRegra, useEditarTransacao } from '@/api/mutacoes';
import { useAvisar } from '@/estado/contextoAvisos';
import type { MapaCategorias } from '@/lib/categorias';

const OPERADORES: Record<string, string> = {
  contem: 'contém',
  comeca_com: 'começa com',
  igual: 'é igual a',
};

/**
 * Depois de trocar a categoria, a API devolve `sugestao_regra` (mas não cria nada). O app
 * oferece criar a regra num aviso com botão.
 */
export function useOferecerRegra(mapa: MapaCategorias) {
  const criarRegra = useCriarRegra();
  const avisar = useAvisar();

  return (sugestao: Esquemas['SugestaoRegra'] | null | undefined) => {
    if (!sugestao) return;
    const categoria = mapa.buscar(sugestao.categoria)?.nome ?? 'esta categoria';
    const operador = OPERADORES[sugestao.operador] ?? sugestao.operador;
    avisar({
      mensagem: `Usar "${categoria}" sempre que a descrição ${operador} "${sugestao.valor}"?`,
      acao: {
        rotulo: 'Criar regra',
        aoTocar: () =>
          criarRegra.mutate(
            {
              campo: sugestao.campo as Esquemas['RegraCategoriaRequest']['campo'],
              operador: sugestao.operador as Esquemas['RegraCategoriaRequest']['operador'],
              valor: sugestao.valor,
              categoria: sugestao.categoria,
            },
            {
              onSuccess: () =>
                avisar({ mensagem: 'Regra criada. As próximas parecidas já vêm com a categoria.' }),
              onError: (erro) => avisar({ mensagem: mensagemAmigavel(erro), tom: 'erro' }),
            },
          ),
      },
    });
  };
}

/** Troca só a categoria de uma transação e oferece a regra sugerida. */
export function useTrocarCategoria(mapa: MapaCategorias) {
  const editar = useEditarTransacao();
  const oferecerRegra = useOferecerRegra(mapa);
  const avisar = useAvisar();

  const trocar = (id: string, categoria: string | null) =>
    editar.mutate(
      { id, categoria },
      {
        onSuccess: (transacao) => {
          if (transacao.sugestao_regra) oferecerRegra(transacao.sugestao_regra);
          else avisar({ mensagem: 'Categoria alterada.' });
        },
        onError: (erro) => avisar({ mensagem: mensagemAmigavel(erro), tom: 'erro' }),
      },
    );

  return { trocar, pendente: editar.isPending };
}
