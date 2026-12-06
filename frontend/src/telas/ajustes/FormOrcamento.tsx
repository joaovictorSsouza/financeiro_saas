import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { OrcamentoDoMes } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useApagarOrcamento, useCriarOrcamento, useEditarOrcamento } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { MapaCategorias } from '@/lib/categorias';
import { rotuloMes, type Mes } from '@/lib/mes';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { Botao } from '@/ui/Botao';
import { SeletorCategoria } from '@/ui/Categorias';
import { EntradaValorLinha, GrupoCampos, Interruptor, Linha } from '@/ui/Formulario';

export type AcaoOrcamento = 'criado' | 'salvo' | 'apagado';

type Props = {
  mapa: MapaCategorias;
  mes: Mes;
  orcamento?: OrcamentoDoMes | undefined;
  /** Categorias que já têm orçamento no mês (não aparecem para um novo). */
  jaOrcadas: ReadonlySet<string>;
  aoConcluir: (acao: AcaoOrcamento, mesesRepetidos: number) => void;
};

/** Limite mensal de uma categoria de gasto no mês escolhido, com "repetir nos próximos meses". */
export function FormOrcamento({ mapa, mes, orcamento, jaOrcadas, aoConcluir }: Props) {
  const criar = useCriarOrcamento(ERRO_NO_FORMULARIO);
  const editar = useEditarOrcamento(ERRO_NO_FORMULARIO);
  const apagar = useApagarOrcamento(ERRO_NO_FORMULARIO);
  const [categoria, setCategoria] = useState<string | null>(orcamento?.categoria ?? null);
  const [limite, setLimite] = useState<number | null>(orcamento?.limite_centavos ?? null);
  const [repetir, setRepetir] = useState(!orcamento);
  const [escolhendo, setEscolhendo] = useState(false);
  const [erros, setErros] = useState<Partial<Record<'categoria' | 'limite' | 'geral', string>>>({});
  const escolhida = mapa.buscar(categoria);
  // Um orçamento por categoria no mês: as que já têm não aparecem no seletor.
  const disponiveis = useMemo(
    () => new MapaCategorias(mapa.todas.filter((c) => !jaOrcadas.has(c.id))),
    [mapa, jaOrcadas],
  );
  const salvando = criar.isPending || editar.isPending;

  const salvar = async () => {
    const novos: typeof erros = {};
    if (!categoria) novos.categoria = 'Escolha a categoria.';
    if (!limite || limite <= 0) novos.limite = 'Informe um limite maior que zero.';
    setErros(novos);
    if (!categoria || !limite || Object.keys(novos).length > 0) return;
    try {
      const salvo = orcamento
        ? await editar.mutateAsync({ id: orcamento.orcamento, limite_centavos: limite, repetir })
        : await criar.mutateAsync({
            categoria,
            mes_referencia: `${mes}-01`,
            limite_centavos: limite,
            repetir,
          });
      aoConcluir(orcamento ? 'salvo' : 'criado', salvo.meses_repetidos);
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      setErros({
        categoria: campos.categoria,
        limite: campos.limite_centavos,
        geral: campos.categoria || campos.limite_centavos ? undefined : mensagemAmigavel(erro),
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
      <p className="text-sm text-secundario">{rotuloMes(mes)}</p>
      <GrupoCampos>
        <div className="flex flex-col py-1">
          <button
            type="button"
            disabled={Boolean(orcamento)}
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
              {!orcamento && (
                <ChevronRight aria-hidden className="size-4 shrink-0 text-secundario" />
              )}
            </span>
          </button>
          {erros.categoria && (
            <p role="alert" className="pb-1 text-right text-xs text-despesa">
              {erros.categoria}
            </p>
          )}
        </div>
        <Linha rotulo="Limite no mês" erro={erros.limite}>
          {(id) => (
            <EntradaValorLinha
              id={id}
              valor={limite}
              aoMudar={setLimite}
              aria-invalid={erros.limite ? true : undefined}
            />
          )}
        </Linha>
        <Interruptor
          ligado={repetir}
          aoMudar={setRepetir}
          rotulo="Repetir nos próximos meses"
          descricao="Copia para os 11 meses seguintes que ainda não têm orçamento."
        />
      </GrupoCampos>
      {erros.geral && (
        <p role="alert" className="text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={salvando}>
        {orcamento ? 'Salvar' : 'Criar orçamento'}
      </Botao>
      {orcamento && (
        <Botao
          variante="fantasma"
          larguraTotal
          carregando={apagar.isPending}
          onClick={async () => {
            try {
              await apagar.mutateAsync(orcamento.orcamento);
              aoConcluir('apagado', 0);
            } catch (erro) {
              setErros({ geral: mensagemAmigavel(erro) });
            }
          }}
        >
          <span className="text-despesa">Apagar orçamento deste mês</span>
        </Botao>
      )}
      <SeletorCategoria
        aberto={escolhendo}
        aoFechar={() => setEscolhendo(false)}
        mapa={disponiveis}
        tipo="gasto"
        selecionada={categoria}
        titulo="Categoria do orçamento"
        aoEscolher={(id) => {
          setCategoria(id);
          setEscolhendo(false);
        }}
      />
    </form>
  );
}
