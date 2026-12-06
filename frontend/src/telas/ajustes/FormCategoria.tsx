import { Check } from 'lucide-react';
import { useState } from 'react';

import type { Categoria } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useApagarCategoria, useCriarCategoria, useEditarCategoria } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { PALETA_CATEGORIAS, type MapaCategorias, type TipoCategoria } from '@/lib/categorias';
import { Botao } from '@/ui/Botao';
import { cx } from '@/ui/classes';
import { EntradaLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';
import { ICONES_CATEGORIA, simboloDaCategoria } from '@/ui/iconesCategoria';

export type AcaoCategoria = 'criada' | 'salva' | 'desativada' | 'reativada' | 'apagada';

type Props = {
  mapa: MapaCategorias;
  /** Sem categoria: criação. */
  categoria?: Categoria | undefined;
  tipo: TipoCategoria;
  aoConcluir: (acao: AcaoCategoria) => void;
};

type Erros = Partial<Record<'nome' | 'geral', string>>;

/**
 * Nome, categoria pai, ícone (grade) e cor (paleta com contraste no tema escuro). A
 * subcategoria usa a cor da pai. Categoria em uso não é apagada (409 do backend): a
 * mensagem aparece com o botão de desativar.
 */
export function FormCategoria({ mapa, categoria, tipo, aoConcluir }: Props) {
  const criar = useCriarCategoria(ERRO_NO_FORMULARIO);
  const editar = useEditarCategoria(ERRO_NO_FORMULARIO);
  const apagar = useApagarCategoria(ERRO_NO_FORMULARIO);
  const [nome, setNome] = useState(categoria?.nome ?? '');
  const [pai, setPai] = useState(categoria?.categoria_pai ?? '');
  const [icone, setIcone] = useState(() =>
    categoria ? simboloDaCategoria(categoria.nome, categoria.icone) : 'tag',
  );
  const [cor, setCor] = useState<string>(() => {
    if (categoria) return mapa.cor(categoria.id);
    return PALETA_CATEGORIAS[mapa.todas.length % PALETA_CATEGORIAS.length]?.cor ?? '#C6F36B';
  });
  const [erros, setErros] = useState<Erros>({});
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const [emUso, setEmUso] = useState<string | null>(null);

  const temFilhas = categoria ? mapa.todas.some((c) => c.categoria_pai === categoria.id) : false;
  const raizes = mapa
    .arvoreCompleta(tipo)
    .map((g) => g.raiz)
    .filter((r) => r.id !== categoria?.id && r.ativa !== false);
  const corDaPai = pai ? mapa.cor(pai) : null;
  const salvando = criar.isPending || editar.isPending;
  const desativada = categoria?.ativa === false;

  const salvar = async () => {
    if (!nome.trim()) {
      setErros({ nome: 'Dê um nome à categoria.' });
      return;
    }
    setErros({});
    const dados = {
      nome: nome.trim(),
      icone,
      categoria_pai: pai || null,
      tipo,
      // A subcategoria guarda a cor da pai (o app sempre usa a da raiz).
      cor: corDaPai ?? cor,
    };
    try {
      if (categoria) await editar.mutateAsync({ id: categoria.id, ...dados });
      else await criar.mutateAsync(dados);
      aoConcluir(categoria ? 'salva' : 'criada');
    } catch (erro) {
      const campos = erro instanceof ErroApi ? errosDeCampo(erro.dados) : {};
      setErros({
        nome: campos.nome,
        geral: campos.nome ? undefined : (campos.categoria_pai ?? mensagemAmigavel(erro)),
      });
    }
  };

  const alternarAtiva = async () => {
    if (!categoria) return;
    try {
      await editar.mutateAsync({ id: categoria.id, ativa: desativada });
      aoConcluir(desativada ? 'reativada' : 'desativada');
    } catch (erro) {
      setErros({ geral: mensagemAmigavel(erro) });
    }
  };

  const apagarDeVez = async () => {
    if (!categoria) return;
    try {
      await apagar.mutateAsync(categoria.id);
      aoConcluir('apagada');
    } catch (erro) {
      setConfirmarApagar(false);
      if (erro instanceof ErroApi && erro.status === 409) setEmUso(erro.message);
      else setErros({ geral: mensagemAmigavel(erro) });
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
        <Linha rotulo="Nome" erro={erros.nome}>
          {(id) => (
            <EntradaLinha
              id={id}
              value={nome}
              maxLength={80}
              autoComplete="off"
              placeholder="Ex.: Pets"
              aria-invalid={erros.nome ? true : undefined}
              onChange={(e) => setNome(e.target.value)}
            />
          )}
        </Linha>
        {!temFilhas && (
          <Linha rotulo="Dentro de">
            {(id) => (
              <SelecaoLinha id={id} value={pai} onChange={(e) => setPai(e.target.value)}>
                <option value="">Nenhuma (principal)</option>
                {raizes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                  </option>
                ))}
              </SelecaoLinha>
            )}
          </Linha>
        )}
      </GrupoCampos>

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-xs text-secundario">Ícone</legend>
        <div className="grid grid-cols-6 gap-2">
          {ICONES_CATEGORIA.map(({ simbolo, Icone, rotulo }) => {
            const escolhido = simbolo === icone;
            return (
              <button
                key={simbolo}
                type="button"
                aria-label={rotulo}
                aria-pressed={escolhido}
                onClick={() => setIcone(simbolo)}
                className={cx(
                  'flex aspect-square min-h-11 items-center justify-center rounded-campo border-2',
                  escolhido ? 'border-texto bg-elevado' : 'border-transparent bg-fundo',
                )}
              >
                <Icone
                  aria-hidden
                  className="size-5"
                  strokeWidth={1.8}
                  style={{ color: corDaPai ?? cor }}
                />
              </button>
            );
          })}
        </div>
      </fieldset>

      {corDaPai ? (
        <p className="text-xs text-secundario">A subcategoria usa a cor da categoria principal.</p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-xs text-secundario">Cor</legend>
          <div className="grid grid-cols-6 gap-2">
            {PALETA_CATEGORIAS.map((opcao) => {
              const escolhida = opcao.cor.toUpperCase() === cor.toUpperCase();
              return (
                <button
                  key={opcao.cor}
                  type="button"
                  aria-label={opcao.nome}
                  aria-pressed={escolhida}
                  onClick={() => setCor(opcao.cor)}
                  className={cx(
                    'flex aspect-square min-h-11 items-center justify-center rounded-full border-2',
                    escolhida ? 'border-texto' : 'border-transparent',
                  )}
                  style={{ backgroundColor: opcao.cor }}
                >
                  {escolhida && <Check aria-hidden className="size-5 text-fundo" />}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {erros.geral && (
        <p role="alert" className="text-sm text-despesa">
          {erros.geral}
        </p>
      )}
      {emUso && (
        <div role="alert" className="flex flex-col gap-2 rounded-item bg-alerta/10 p-3 text-sm">
          <p className="text-alerta">{emUso}</p>
          {!desativada && (
            <Botao variante="secundario" tamanho="normal" onClick={() => void alternarAtiva()}>
              Desativar categoria
            </Botao>
          )}
        </div>
      )}

      <Botao type="submit" larguraTotal carregando={salvando}>
        {categoria ? 'Salvar' : 'Adicionar categoria'}
      </Botao>

      {categoria && (
        <div className="flex flex-col gap-2">
          <Botao variante="secundario" larguraTotal onClick={() => void alternarAtiva()}>
            {desativada ? 'Reativar' : 'Desativar'}
          </Botao>
          {confirmarApagar ? (
            <div className="flex flex-col gap-2 rounded-item bg-despesa/10 p-3">
              <p className="text-sm">
                Apagar de vez? As regras e os orçamentos desta categoria também somem.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Botao
                  variante="secundario"
                  tamanho="normal"
                  onClick={() => setConfirmarApagar(false)}
                >
                  Cancelar
                </Botao>
                <Botao
                  variante="perigo"
                  tamanho="normal"
                  carregando={apagar.isPending}
                  onClick={() => void apagarDeVez()}
                >
                  Apagar
                </Botao>
              </div>
            </div>
          ) : (
            <Botao variante="fantasma" larguraTotal onClick={() => setConfirmarApagar(true)}>
              <span className="text-despesa">Apagar categoria</span>
            </Botao>
          )}
          <p className="text-xs text-secundario">
            Desativada, ela some dos lançamentos e dos filtros, mas o histórico continua.
            {categoria.categoria_pai ? '' : ' Desativar vale também para as subcategorias.'}
          </p>
        </div>
      )}
    </form>
  );
}
