import type { UseQueryResult } from '@tanstack/react-query';
import { Inbox, RefreshCw, TriangleAlert, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { ehErroDeRede, mensagemAmigavel } from '@/api/erros';

import { Botao } from './Botao';
import { cx } from './classes';

/** Bloco cinza pulsante no lugar do conteúdo que está carregando. */
export function Esqueleto({ className }: { className?: string }) {
  return <div aria-hidden className={cx('animate-pulse rounded-cartao bg-cartao', className)} />;
}

export function Carregando({
  linhas = 3,
  rotulo = 'Carregando',
}: {
  linhas?: number;
  rotulo?: string;
}) {
  return (
    <div role="status" aria-label={rotulo} aria-busy className="flex flex-col gap-3.5">
      {Array.from({ length: linhas }, (_, i) => (
        <Esqueleto key={i} className={i === 0 ? 'h-32' : 'h-20'} />
      ))}
    </div>
  );
}

/** Esqueleto no formato de uma tela de lista: um bloco de resumo (opcional) e as linhas. */
export function EsqueletoLista({
  rotulo,
  resumo,
  linhas = 6,
}: {
  rotulo: string;
  resumo?: string;
  linhas?: number;
}) {
  return (
    <div role="status" aria-label={rotulo} aria-busy className="flex flex-col gap-2.5">
      {resumo && <Esqueleto className={resumo} />}
      {Array.from({ length: linhas }, (_, i) => (
        <Esqueleto key={i} className="h-14" />
      ))}
    </div>
  );
}

type EstadoProps = {
  titulo: string;
  descricao?: ReactNode;
  icone?: ReactNode;
  acao?: ReactNode;
  className?: string;
};

function Estado({ titulo, descricao, icone, acao, className }: EstadoProps) {
  return (
    <div
      className={cx(
        'flex flex-col items-center gap-3 rounded-cartao bg-cartao px-6 py-10 text-center',
        className,
      )}
    >
      {icone && (
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-elevado text-secundario"
        >
          {icone}
        </span>
      )}
      <h2 className="text-base font-semibold">{titulo}</h2>
      {descricao && <p className="max-w-[32ch] text-sm text-secundario">{descricao}</p>}
      {acao && <div className="mt-2 w-full max-w-xs">{acao}</div>}
    </div>
  );
}

export function Vazio({ icone = <Inbox className="size-6" />, ...props }: EstadoProps) {
  return <Estado icone={icone} {...props} />;
}

export function Erro({
  erro,
  aoTentarDeNovo,
  titulo,
}: {
  erro?: unknown;
  aoTentarDeNovo?: () => void;
  titulo?: string;
}) {
  const offline = ehErroDeRede(erro);
  return (
    <div role="alert">
      <Estado
        icone={offline ? <WifiOff className="size-6" /> : <TriangleAlert className="size-6" />}
        titulo={titulo ?? (offline ? 'Você está sem conexão' : 'Não deu para carregar')}
        descricao={mensagemAmigavel(erro)}
        acao={
          aoTentarDeNovo && (
            <Botao
              variante="secundario"
              tamanho="normal"
              larguraTotal
              icone={<RefreshCw className="size-4" />}
              onClick={aoTentarDeNovo}
            >
              Tentar de novo
            </Botao>
          )
        }
      />
    </div>
  );
}

/** Sem rede e sem nada em cache para mostrar. */
export function TelaOffline() {
  return (
    <Estado
      icone={<WifiOff className="size-6" />}
      titulo="Você está sem conexão"
      descricao="Assim que a internet voltar, os dados aparecem aqui sozinhos."
    />
  );
}

/** Dados anteriores (placeholderData) enquanto os novos carregam: esmaecidos, com
 * `aria-busy`. Sem `ativo`, não muda nada no layout. */
export function Esmaecido({ ativo, children }: { ativo: boolean; children: ReactNode }) {
  if (!ativo) return <>{children}</>;
  return (
    <div aria-busy className="flex flex-col gap-3.5 opacity-60 transition-opacity">
      {children}
    </div>
  );
}

type EstadoConsultaProps<T> = {
  consulta: UseQueryResult<T>;
  children: (dados: T) => ReactNode;
  carregando?: ReactNode;
};

/** Mostra carregando, offline, erro ou o conteúdo de uma consulta do TanStack Query. */
export function EstadoConsulta<T>({ consulta, children, carregando }: EstadoConsultaProps<T>) {
  if (consulta.isSuccess) {
    return <Esmaecido ativo={consulta.isPlaceholderData}>{children(consulta.data)}</Esmaecido>;
  }
  if (consulta.isError) {
    return <Erro erro={consulta.error} aoTentarDeNovo={() => void consulta.refetch()} />;
  }
  // Sem rede, o TanStack Query pausa a consulta em vez de falhar.
  if (consulta.fetchStatus === 'paused') return <TelaOffline />;
  return <>{carregando ?? <Carregando />}</>;
}
