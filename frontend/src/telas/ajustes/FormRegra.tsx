import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { consultas, type Regra } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useApagarRegra, useCriarRegra, useEditarRegra } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import type { MapaCategorias } from '@/lib/categorias';
import { dataCurta } from '@/lib/datas';
import { formatarCentavos } from '@/lib/dinheiro';
import { ROTULO_OPERADOR, textoPrevia, type OperadorRegra } from '@/lib/regras';
import { useAtrasado } from '@/lib/useAtrasado';
import { Botao } from '@/ui/Botao';
import { SeletorCategoria } from '@/ui/Categorias';
import { EntradaLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';
import { AvatarCategoria } from '@/ui/AvatarCategoria';

export type AcaoRegra = 'criada' | 'salva' | 'apagada';

type Props = {
  mapa: MapaCategorias;
  regra?: Regra | undefined;
  /** Prioridade da regra nova (acima de todas). */
  prioridadeNova: number;
  aoConcluir: (acao: AcaoRegra) => void;
};

const OPERADORES: OperadorRegra[] = ['contem', 'comeca_com', 'igual'];

/** Texto, operador e categoria, com a prévia de quantas transações existentes a regra pega. */
export function FormRegra({ mapa, regra, prioridadeNova, aoConcluir }: Props) {
  const criar = useCriarRegra(ERRO_NO_FORMULARIO);
  const editar = useEditarRegra(ERRO_NO_FORMULARIO);
  const apagar = useApagarRegra(ERRO_NO_FORMULARIO);
  const [operador, setOperador] = useState<OperadorRegra>(regra?.operador ?? 'contem');
  const [valor, setValor] = useState(regra?.valor ?? '');
  const [categoria, setCategoria] = useState<string | null>(regra?.categoria ?? null);
  const [escolhendo, setEscolhendo] = useState(false);
  const [erros, setErros] = useState<Partial<Record<'valor' | 'categoria' | 'geral', string>>>({});

  const texto = useAtrasado(valor.trim(), 400);
  const previa = useQuery({
    ...consultas.previaRegra({ operador, valor: texto, categoria }),
    enabled: texto.length >= 2,
  });
  const escolhida = mapa.buscar(categoria);
  const salvando = criar.isPending || editar.isPending;

  const salvar = async () => {
    const novos: typeof erros = {};
    if (!valor.trim()) novos.valor = 'Informe o texto da descrição.';
    if (!categoria) novos.categoria = 'Escolha a categoria.';
    setErros(novos);
    if (!categoria || Object.keys(novos).length > 0) return;
    const dados = { campo: 'descricao' as const, operador, valor: valor.trim(), categoria };
    try {
      if (regra) await editar.mutateAsync({ id: regra.id, ...dados });
      else await criar.mutateAsync({ ...dados, prioridade: prioridadeNova });
      aoConcluir(regra ? 'salva' : 'criada');
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      setErros({
        valor: campos.valor,
        categoria: campos.categoria,
        geral: campos.valor || campos.categoria ? undefined : mensagemAmigavel(erro),
      });
    }
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
      className="flex flex-col gap-4 pb-2"
    >
      <GrupoCampos>
        <Linha rotulo="Descrição">
          {(id) => (
            <SelecaoLinha
              id={id}
              value={operador}
              onChange={(e) => setOperador(e.target.value as OperadorRegra)}
            >
              {OPERADORES.map((o) => (
                <option key={o} value={o}>
                  {ROTULO_OPERADOR[o]}
                </option>
              ))}
            </SelecaoLinha>
          )}
        </Linha>
        <Linha rotulo="Texto" erro={erros.valor}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={valor}
              maxLength={255}
              autoComplete="off"
              autoCapitalize="none"
              placeholder="Ex.: uber"
              aria-invalid={erros.valor ? true : undefined}
              onChange={(e) => setValor(e.target.value)}
            />
          )}
        </Linha>
        <div className="flex flex-col py-1">
          <button
            type="button"
            onClick={() => setEscolhendo(true)}
            className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm"
          >
            <span className="shrink-0 text-secundario">Categoria</span>
            <span className="flex min-w-0 items-center gap-2">
              {escolhida && (
                <AvatarCategoria
                  categoria={escolhida}
                  cor={mapa.cor(escolhida.id)}
                  className="size-7"
                />
              )}
              <span className="truncate text-base">{escolhida?.nome ?? 'Escolher'}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-secundario" />
            </span>
          </button>
          {erros.categoria && (
            <p role="alert" className="pb-1 text-right text-xs text-despesa">
              {erros.categoria}
            </p>
          )}
        </div>
      </GrupoCampos>

      <section aria-label="Prévia" aria-live="polite" className="flex flex-col gap-2 px-1">
        {texto.length < 2 ? (
          <p className="text-xs text-secundario">
            Sem acentos nem maiúsculas: “uber” pega “UBER *TRIP”. Não muda as categorias que você
            escolheu à mão.
          </p>
        ) : previa.data ? (
          <>
            <p className="text-sm">{textoPrevia(previa.data.total, previa.data.mudariam)}</p>
            {previa.data.exemplos.length > 0 && (
              <ul className="flex flex-col gap-1 text-xs text-secundario">
                {previa.data.exemplos.map((e) => (
                  <li key={e.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {dataCurta(e.data)} · {e.descricao}
                    </span>
                    <span className="shrink-0 num">{formatarCentavos(e.valor_centavos)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : previa.isError ? (
          <p className="text-xs text-despesa">{mensagemAmigavel(previa.error)}</p>
        ) : (
          <p className="text-xs text-secundario">Calculando a prévia…</p>
        )}
      </section>

      {erros.geral && (
        <p role="alert" className="text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={salvando}>
        {regra ? 'Salvar' : 'Criar regra'}
      </Botao>
      {regra && (
        <Botao
          variante="fantasma"
          larguraTotal
          carregando={apagar.isPending}
          onClick={async () => {
            try {
              await apagar.mutateAsync(regra.id);
              aoConcluir('apagada');
            } catch (erro) {
              setErros({ geral: mensagemAmigavel(erro) });
            }
          }}
        >
          <span className="text-despesa">Apagar regra</span>
        </Botao>
      )}

      <SeletorCategoria
        aberto={escolhendo}
        aoFechar={() => setEscolhendo(false)}
        mapa={mapa}
        tipo="todos"
        selecionada={categoria}
        aoEscolher={(id) => {
          setCategoria(id);
          setEscolhendo(false);
        }}
      />
    </form>
  );
}
