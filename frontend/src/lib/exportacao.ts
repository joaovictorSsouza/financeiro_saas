import { fetchAutenticado } from '@/auth/sessao';
import { ErroApi } from '@/api/erros';

import type { Mes } from './mes';

export type PeriodoExportacao = { mes: Mes } | { inicio: string; fim: string };

/** Nome que o backend manda no Content-Disposition; sem ele, um nome pelo período. */
export function nomeDoArquivo(cabecalho: string | null, periodo: PeriodoExportacao): string {
  const nome = /filename="([^"]+)"/.exec(cabecalho ?? '')?.[1];
  if (nome) return nome;
  return 'mes' in periodo
    ? `transacoes_${periodo.mes}.csv`
    : `transacoes_${periodo.inicio}_a_${periodo.fim}.csv`;
}

/** Busca o CSV gerado no backend (com o token) e devolve como arquivo. */
export async function baixarCsv(periodo: PeriodoExportacao): Promise<File> {
  const query = new URLSearchParams(periodo);
  const resposta = await fetchAutenticado(
    new Request(`${window.location.origin}/api/v1/transacoes/exportar/?${query.toString()}`),
  );
  if (!resposta.ok) {
    let dados: unknown = null;
    try {
      dados = await resposta.json();
    } catch {
      // corpo vazio ou não-JSON
    }
    throw new ErroApi(resposta.status, dados);
  }
  const blob = await resposta.blob();
  return new File([blob], nomeDoArquivo(resposta.headers.get('Content-Disposition'), periodo), {
    type: 'text/csv',
  });
}

/** O iPhone abre a folha de compartilhar (Salvar em Arquivos, Mail, WhatsApp...)? */
export function podeCompartilhar(arquivo: File): boolean {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [arquivo] });
}

/**
 * Compartilha (Web Share API) ou baixa o arquivo. Chame direto no toque: o Safari só abre a
 * folha de compartilhar dentro do gesto do usuário. Cancelar a folha não é erro.
 */
export async function entregarArquivo(arquivo: File): Promise<void> {
  if (podeCompartilhar(arquivo)) {
    try {
      await navigator.share({ files: [arquivo], title: arquivo.name });
    } catch (erro) {
      if (erro instanceof DOMException && erro.name === 'AbortError') return;
      throw erro;
    }
    return;
  }
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = arquivo.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
