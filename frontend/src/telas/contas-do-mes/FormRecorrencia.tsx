import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import type { Recorrencia } from '@/api/consultas';
import { useContas } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useCriarRecorrencia, useEditarRecorrencia } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import type { MapaCategorias } from '@/lib/categorias';
import { contasAtivas } from '@/lib/contas';
import { hojeISO } from '@/lib/datas';
import { normalizar } from '@/lib/texto';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { Botao } from '@/ui/Botao';
import { SeletorCategoria } from '@/ui/Categorias';
import { Carregando, Erro } from '@/ui/Estados';
import { EntradaLinha, EntradaValorLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';
import { Segmentado } from '@/ui/Segmentado';

export type TipoRecorrencia = NonNullable<Recorrencia['tipo']>;

/** Valores para começar um cadastro (atalhos do primeiro acesso: "Salário", "Aluguel"...). */
export type PredefinicaoRecorrencia = {
  tipo: TipoRecorrencia;
  nome?: string;
  /** Nome da categoria a pré-selecionar, se existir. */
  categoria?: string;
  /** Id da categoria (tem preferência sobre o nome). */
  categoriaId?: string | null;
  valor?: number;
  dia?: number;
  contaPadrao?: string;
};

export type AcaoRecorrencia = 'criada' | 'salva' | 'desativada' | 'reativada';

type Props = {
  recorrencia?: Recorrencia | undefined;
  predefinicao?: PredefinicaoRecorrencia;
  aoConcluir: (recorrencia: Recorrencia, acao: AcaoRecorrencia) => void;
};

type Campo = 'nome' | 'valor' | 'dia' | 'categoria' | 'inicio' | 'fim' | 'parcelas' | 'geral';
type Erros = Partial<Record<Campo, string>>;

const CAMPOS_API: Record<string, Campo> = {
  nome: 'nome',
  valor_previsto_centavos: 'valor',
  dia_do_mes: 'dia',
  categoria: 'categoria',
  inicio: 'inicio',
  fim: 'fim',
  total_parcelas: 'parcelas',
};

function primeiroDiaDoMes(): string {
  return `${hojeISO().slice(0, 8)}01`;
}

function inteiroOuNulo(texto: string): number | null {
  return /^\d+$/.test(texto.trim()) ? Number(texto.trim()) : null;
}

/** Cadastro de conta fixa (a pagar) ou receita fixa: cria e edita recorrências. */
export function FormRecorrencia(props: Props) {
  const categorias = useMapaCategorias();
  // A categoria pré-selecionada depende da lista: espera ela chegar.
  if (categorias.isError) {
    return <Erro erro={categorias.error} aoTentarDeNovo={() => void categorias.refetch()} />;
  }
  if (!categorias.isSuccess) return <Carregando linhas={2} />;
  return <FormRecorrenciaCarregado {...props} mapa={categorias.mapa} />;
}

function FormRecorrenciaCarregado({
  recorrencia,
  predefinicao,
  aoConcluir,
  mapa,
}: Props & { mapa: MapaCategorias }) {
  const { data: contas = [] } = useContas();
  const criar = useCriarRecorrencia(ERRO_NO_FORMULARIO);
  const editar = useEditarRecorrencia(ERRO_NO_FORMULARIO);

  const [tipo, setTipo] = useState<TipoRecorrencia>(
    recorrencia?.tipo ?? predefinicao?.tipo ?? 'conta',
  );
  const [nome, setNome] = useState(recorrencia?.nome ?? predefinicao?.nome ?? '');
  const [valor, setValor] = useState<number | null>(
    recorrencia?.valor_previsto_centavos ?? predefinicao?.valor ?? null,
  );
  const [dia, setDia] = useState(
    recorrencia ? String(recorrencia.dia_do_mes) : String(predefinicao?.dia ?? ''),
  );
  const [categoria, setCategoria] = useState<string | null>(() => {
    if (recorrencia) return recorrencia.categoria;
    if (predefinicao?.categoriaId && mapa.buscar(predefinicao.categoriaId)) {
      return predefinicao.categoriaId;
    }
    if (!predefinicao?.categoria) return null;
    const procurada = normalizar(predefinicao.categoria);
    return mapa.todas.find((c) => normalizar(c.nome) === procurada)?.id ?? null;
  });
  const [contaPadrao, setContaPadrao] = useState(
    recorrencia?.conta_padrao ?? predefinicao?.contaPadrao ?? '',
  );
  const [inicio, setInicio] = useState(recorrencia?.inicio ?? primeiroDiaDoMes());
  const [fim, setFim] = useState(recorrencia?.fim ?? '');
  const [parcelas, setParcelas] = useState(
    recorrencia?.total_parcelas ? String(recorrencia.total_parcelas) : '',
  );
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [erros, setErros] = useState<Erros>({});

  const tipoCategoria = tipo === 'conta' ? 'gasto' : 'receita';
  const escolhida = mapa.buscar(categoria);
  const salvando = criar.isPending || editar.isPending;
  const ativas = contasAtivas(contas);

  const trocarTipo = (novo: TipoRecorrencia) => {
    setTipo(novo);
    // A categoria precisa ser do tipo certo (gasto para conta, receita para receita).
    if (escolhida && escolhida.tipo !== (novo === 'conta' ? 'gasto' : 'receita'))
      setCategoria(null);
  };

  const validar = (): Erros => {
    const e: Erros = {};
    const numeroDia = inteiroOuNulo(dia);
    if (!nome.trim()) e.nome = 'Dê um nome.';
    if (valor === null || valor <= 0) e.valor = 'Informe o valor previsto.';
    if (numeroDia === null || numeroDia < 1 || numeroDia > 31) e.dia = 'Use um dia de 1 a 31.';
    if (!categoria) e.categoria = 'Escolha a categoria.';
    if (!inicio) e.inicio = 'Informe o início.';
    if (fim && inicio && fim < inicio) e.fim = 'O fim deve ser depois do início.';
    if (parcelas.trim() && (inteiroOuNulo(parcelas) ?? 0) < 1)
      e.parcelas = 'Use um número inteiro.';
    return e;
  };

  const salvar = async () => {
    const novosErros = validar();
    setErros(novosErros);
    if (Object.keys(novosErros).length > 0 || !categoria || valor === null) return;
    const dados = {
      tipo,
      nome: nome.trim(),
      valor_previsto_centavos: valor,
      dia_do_mes: Number(dia),
      categoria,
      conta_padrao: contaPadrao || null,
      inicio,
      fim: fim || null,
      total_parcelas: inteiroOuNulo(parcelas),
    };
    try {
      const salva = recorrencia
        ? await editar.mutateAsync({ id: recorrencia.id, ...dados })
        : await criar.mutateAsync(dados);
      aoConcluir(salva, recorrencia ? 'salva' : 'criada');
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      const mapeados: Erros = {};
      for (const [chave, mensagem] of Object.entries(campos)) {
        const campo = CAMPOS_API[chave];
        if (campo) mapeados[campo] = mensagem;
      }
      if (Object.keys(mapeados).length === 0) mapeados.geral = mensagemAmigavel(erro);
      setErros(mapeados);
    }
  };

  const alternarAtiva = async () => {
    if (!recorrencia) return;
    const ativa = recorrencia.ativa === false;
    try {
      const salva = await editar.mutateAsync({ id: recorrencia.id, ativa });
      aoConcluir(salva, ativa ? 'reativada' : 'desativada');
    } catch (erro) {
      setErros({ geral: mensagemAmigavel(erro) });
    }
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
      className="flex flex-col gap-4"
    >
      <Segmentado
        rotulo="Tipo"
        fundo="fundo"
        valor={tipo}
        aoMudar={trocarTipo}
        opcoes={[
          { valor: 'conta', rotulo: 'Conta a pagar', tom: 'despesa' },
          { valor: 'receita', rotulo: 'Receita', tom: 'destaque' },
        ]}
      />
      <GrupoCampos>
        <Linha rotulo="Nome" erro={erros.nome}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={nome}
              maxLength={120}
              placeholder={tipo === 'conta' ? 'Ex.: Aluguel' : 'Ex.: Salário'}
              aria-invalid={erros.nome ? true : undefined}
              onChange={(e) => setNome(e.target.value)}
            />
          )}
        </Linha>
        <Linha rotulo="Valor previsto" erro={erros.valor}>
          {(id) => (
            <EntradaValorLinha
              id={id}
              valor={valor}
              aoMudar={setValor}
              aria-invalid={erros.valor ? true : undefined}
            />
          )}
        </Linha>
        <Linha rotulo={tipo === 'conta' ? 'Vence todo dia' : 'Cai todo dia'} erro={erros.dia}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={dia}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              placeholder="1 a 31"
              aria-invalid={erros.dia ? true : undefined}
              onChange={(e) => setDia(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Linha>
        <div className="flex flex-col py-1">
          <button
            type="button"
            onClick={() => setSeletorAberto(true)}
            aria-invalid={erros.categoria ? true : undefined}
            className="flex min-h-12 items-center justify-between gap-3 text-sm"
          >
            <span className="shrink-0 text-secundario">Categoria</span>
            <span className="flex min-w-0 items-center gap-2">
              {escolhida ? (
                <>
                  <AvatarCategoria
                    categoria={escolhida}
                    cor={mapa.cor(escolhida.id)}
                    className="size-7"
                  />
                  <span className="truncate text-base">{escolhida.nome}</span>
                </>
              ) : (
                <span className="text-base text-mudo">Escolher</span>
              )}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-secundario" />
            </span>
          </button>
          {erros.categoria && (
            <p role="alert" className="pb-1 text-right text-xs text-despesa">
              {erros.categoria}
            </p>
          )}
        </div>
        <Linha rotulo={tipo === 'conta' ? 'Pagar com' : 'Receber em'}>
          {(id) => (
            <SelecaoLinha
              id={id}
              value={contaPadrao}
              onChange={(e) => setContaPadrao(e.target.value)}
            >
              <option value="">Qualquer conta</option>
              {ativas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </SelecaoLinha>
          )}
        </Linha>
      </GrupoCampos>

      <GrupoCampos>
        <Linha rotulo="Começa em" erro={erros.inicio}>
          {(id) => (
            <EntradaLinha
              id={id}
              type="date"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
            />
          )}
        </Linha>
        <Linha rotulo="Termina em (opcional)" erro={erros.fim}>
          {(id) => (
            <EntradaLinha
              id={id}
              type="date"
              value={fim}
              min={inicio}
              onChange={(e) => setFim(e.target.value)}
            />
          )}
        </Linha>
        <Linha rotulo="Parcelas (opcional)" erro={erros.parcelas}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={parcelas}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              placeholder="Ex.: 12"
              onChange={(e) => setParcelas(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Linha>
      </GrupoCampos>

      {erros.geral && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={salvando}>
        {recorrencia
          ? 'Salvar'
          : tipo === 'conta'
            ? 'Adicionar conta fixa'
            : 'Adicionar receita fixa'}
      </Botao>
      {recorrencia && (
        <>
          <Botao
            variante="secundario"
            larguraTotal
            disabled={salvando}
            onClick={() => void alternarAtiva()}
          >
            {recorrencia.ativa === false ? 'Reativar' : 'Desativar'}
          </Botao>
          <p className="px-1 text-xs text-secundario">
            Mudanças valem do mês atual em diante. Desativar apaga as previsões que ainda não
            venceram; as já pagas nunca mudam.
          </p>
        </>
      )}

      <SeletorCategoria
        aberto={seletorAberto}
        aoFechar={() => setSeletorAberto(false)}
        mapa={mapa}
        tipo={tipoCategoria}
        selecionada={categoria}
        aoEscolher={(id) => {
          setCategoria(id);
          setSeletorAberto(false);
        }}
      />
    </form>
  );
}
