import { Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

import { useContas, type Conta } from '@/api/consultas';
import { mensagemAmigavel } from '@/api/erros';
import { useApagarTransacao, useCriarTransacao } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import type { MapaCategorias } from '@/lib/categorias';
import { contaPadrao, contasAtivas, gravarUltimaConta } from '@/lib/contas';
import { dataCurta, hojeISO } from '@/lib/datas';
import { detalheDoAlertaDeOrcamento } from '@/lib/dashboard';
import { formatarCentavos } from '@/lib/dinheiro';
import { AVISO_ANTERIOR_AO_AJUSTE, anteriorAoAjuste } from '@/lib/posicao';
import { BotaoLink, Botao } from '@/ui/Botao';
import { CampoValor } from '@/ui/CampoValor';
import { GradeCategorias } from '@/ui/Categorias';
import { Carregando, Erro, Vazio } from '@/ui/Estados';
import { EntradaLinha, GrupoCampos, Linha, SelecaoLinha } from '@/ui/Formulario';
import { Segmentado } from '@/ui/Segmentado';

type Tipo = 'saida' | 'entrada';

/**
 * Lançamento rápido (botão "+"), como em docs/design/telas/Lancamento.dc.html. Depois de
 * digitar o valor, são 2 toques: a categoria e "Salvar". Data (hoje) e conta (a última
 * usada) já vêm preenchidas.
 */
export function Lancamento() {
  const navegar = useNavigate();
  const local = useLocation();
  const contas = useContas();
  const categorias = useMapaCategorias();

  // Abriu direto nesta rota (sem histórico no app): "Cancelar" volta para o início.
  const voltar = () => void (local.key === 'default' ? navegar('/') : navegar(-1));

  // Estados sem formulário: o conteúdo é a única área de rolagem.
  const rolavel = (filhos: ReactNode) => (
    <main data-rolagem className="min-h-0 flex-1 px-5 pb-safe">
      {filhos}
    </main>
  );

  let conteudo;
  if (contas.isError || categorias.isError) {
    conteudo = rolavel(
      <Erro
        erro={contas.error ?? categorias.error}
        aoTentarDeNovo={() => {
          void contas.refetch();
          void categorias.refetch();
        }}
      />,
    );
  } else if (!contas.isSuccess || !categorias.isSuccess) {
    conteudo = rolavel(<Carregando linhas={3} />);
  } else if (contasAtivas(contas.data).length === 0) {
    conteudo = rolavel(
      <Vazio
        icone={<Wallet className="size-6" />}
        titulo="Cadastre uma conta primeiro"
        descricao="O lançamento precisa de uma conta (corrente, carteira, cartão...)."
        acao={
          <BotaoLink to="/ajustes/contas" larguraTotal>
            Minhas contas
          </BotaoLink>
        }
      />,
    );
  } else {
    conteudo = <FormLancamento contas={contas.data} mapa={categorias.mapa} aoConcluir={voltar} />;
  }

  return (
    // App shell em tela cheia: o topo (Cancelar) e o "Salvar" ficam fixos; só os campos
    // rolam. Com o teclado aberto, a tela encolhe para a área visível (src/layout/viewport.ts)
    // e o "Salvar" fica logo acima do teclado.
    <div className="flex h-full flex-col bg-sobreposicao pt-safe">
      <div className="mx-auto mt-2 flex min-h-0 w-full max-w-xl flex-1 flex-col gap-4 rounded-t-sheet bg-cartao pt-2.5">
        <span
          aria-hidden
          className="h-[5px] w-10 shrink-0 self-center rounded-full bg-borda-forte"
        />
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center px-5">
          <button
            type="button"
            onClick={voltar}
            className="inline-flex min-h-11 items-center justify-self-start text-[15px] text-secundario"
          >
            Cancelar
          </button>
          <h1 className="text-base font-semibold">Novo lançamento</h1>
          <span />
        </div>
        {conteudo}
      </div>
    </div>
  );
}

function FormLancamento({
  contas,
  mapa,
  aoConcluir,
}: {
  contas: Conta[];
  mapa: MapaCategorias;
  aoConcluir: () => void;
}) {
  const [parametros] = useSearchParams();
  const criar = useCriarTransacao(ERRO_NO_FORMULARIO);
  const apagar = useApagarTransacao();
  const avisar = useAvisar();
  const [tipo, setTipo] = useState<Tipo>(
    parametros.get('tipo') === 'entrada' ? 'entrada' : 'saida',
  );
  const [valor, setValor] = useState<number | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [data, setData] = useState(hojeISO);
  const [conta, setConta] = useState(() => contaPadrao(contas) ?? '');
  const [erro, setErro] = useState<string | null>(null);

  const gasto = tipo === 'saida';
  const nomeCategoria = mapa.buscar(categoria)?.nome;
  const podeSalvar = valor !== null && valor > 0 && conta !== '' && data !== '';

  const trocarTipo = (novo: Tipo) => {
    setTipo(novo);
    setCategoria(null); // categorias de gasto e de receita são diferentes
  };

  const salvar = async () => {
    if (!podeSalvar) return;
    setErro(null);
    try {
      const criada = await criar.mutateAsync({
        tipo,
        valor_centavos: valor,
        categoria,
        conta,
        data,
        descricao: descricao.trim() || nomeCategoria || (gasto ? 'Gasto' : 'Receita'),
      });
      gravarUltimaConta(conta);
      avisar({
        mensagem: criada.agendada
          ? `${gasto ? 'Gasto' : 'Receita'} de ${formatarCentavos(valor)} agendado para ${dataCurta(criada.data)}: entra no saldo nesse dia.`
          : `${gasto ? 'Gasto' : 'Receita'} de ${formatarCentavos(valor)} salvo.`,
        detalhe: detalheDoAlertaDeOrcamento(criada.alerta_orcamento),
        acao: {
          rotulo: 'Desfazer',
          aoTocar: () =>
            apagar.mutate(criada.id, {
              onSuccess: () => avisar({ mensagem: 'Lançamento desfeito.' }),
              // Falhou: o aviso vermelho global (MutationCache) avisa.
            }),
        },
      });
      aoConcluir();
    } catch (e) {
      setErro(mensagemAmigavel(e));
    }
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <main data-rolagem className="flex min-h-0 flex-1 flex-col gap-[18px] px-5 pb-4">
        <Segmentado
          rotulo="Tipo de lançamento"
          fundo="fundo"
          valor={tipo}
          aoMudar={trocarTipo}
          opcoes={[
            { valor: 'saida', rotulo: 'Gasto', tom: 'despesa' },
            { valor: 'entrada', rotulo: 'Receita', tom: 'destaque' },
          ]}
        />

        {/* O foco no valor abre o teclado numérico assim que o painel abre. */}
        <CampoValor valor={valor} aoMudar={setValor} autoFocus />

        <div className="flex flex-col gap-2.5">
          <span className="text-[13px] text-secundario">Categoria</span>
          <GradeCategorias
            mapa={mapa}
            tipo={gasto ? 'gasto' : 'receita'}
            selecionada={categoria}
            aoEscolher={setCategoria}
          />
        </div>

        <GrupoCampos>
          <Linha rotulo="Descrição">
            {(id) => (
              <EntradaLinha
                id={id}
                value={descricao}
                maxLength={255}
                placeholder={nomeCategoria ?? 'Opcional'}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => setDescricao(e.target.value)}
              />
            )}
          </Linha>
          <Linha rotulo="Data">
            {(id) => (
              <EntradaLinha
                id={id}
                type="date"
                value={data}
                max="9999-12-31"
                onChange={(e) => setData(e.target.value)}
              />
            )}
          </Linha>
          <Linha rotulo={gasto ? 'Pago com' : 'Recebido em'}>
            {(id) => (
              <SelecaoLinha id={id} value={conta} onChange={(e) => setConta(e.target.value)}>
                {contasAtivas(contas).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </SelecaoLinha>
            )}
          </Linha>
        </GrupoCampos>

        {anteriorAoAjuste(
          data,
          contas.find((c) => c.id === conta),
        ) && (
          <p role="note" className="rounded-campo bg-alerta/10 px-4 py-3 text-sm text-alerta">
            {AVISO_ANTERIOR_AO_AJUSTE}
          </p>
        )}

        {erro && (
          <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
            {erro}
          </p>
        )}
      </main>

      <div className="shrink-0 border-t border-divisoria px-5 pt-3 pb-safe teclado:pb-3">
        <Botao type="submit" larguraTotal disabled={!podeSalvar} carregando={criar.isPending}>
          {gasto ? 'Salvar gasto' : 'Salvar receita'}
        </Botao>
      </div>
    </form>
  );
}
