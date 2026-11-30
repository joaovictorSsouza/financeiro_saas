import type { QueryClient } from '@tanstack/react-query';

import type { Mes } from '@/lib/mes';

import { consultas, filtrosPadrao } from './consultas';

const ignorar = () => undefined;

/** `query()` não aceita `placeholderData` (só faz sentido numa tela). */
function semPlaceholder<T extends { placeholderData?: unknown }>(
  opcoes: T,
): Omit<T, 'placeholderData'> {
  const copia = { ...opcoes };
  delete copia.placeholderData;
  return copia;
}

/**
 * Pré-carrega o que as abas mostram ao abrir (Início, Transações, Contas do mês e Análises), para a
 * troca de aba já ter dados. Tudo em paralelo; o que ainda está fresco (staleTime) volta do
 * cache sem requisição. Na abertura do app, as requisições esperam a renovação do token
 * (uma só, compartilhada em `sessao.ts`) e saem juntas assim que ela volta. Erros ficam
 * para a tela, que busca de novo ao abrir.
 */
export function prefetchAbas(cliente: QueryClient, mes: Mes): Promise<unknown> {
  return Promise.all([
    cliente.query(semPlaceholder(consultas.resumo(mes))).catch(ignorar),
    cliente.query(semPlaceholder(consultas.evolucao(mes))).catch(ignorar),
    cliente.query(semPlaceholder(consultas.ocorrencias(mes))).catch(ignorar),
    cliente.query(semPlaceholder(consultas.analises('mes', mes))).catch(ignorar),
    cliente.query(semPlaceholder(consultas.semCategoria(mes))).catch(ignorar),
    cliente.infiniteQuery(semPlaceholder(consultas.transacoes(filtrosPadrao(mes)))).catch(ignorar),
    cliente.query(consultas.contas()).catch(ignorar),
    cliente.query(consultas.categorias()).catch(ignorar),
    cliente.query(consultas.me()).catch(ignorar),
  ]);
}
