import { ChevronRight, Trash2 } from 'lucide-react';
import { useState } from 'react';

import type { Esquemas } from '@/api/cliente';
import type { Conta, Transacao } from '@/api/consultas';
import { ErroApi, errosDeCampo, mensagemAmigavel } from '@/api/erros';
import { useApagarTransacao, useEditarTransacao } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { useAvisar } from '@/estado/contextoAvisos';
import type { MapaCategorias } from '@/lib/categorias';
import { contasAtivas } from '@/lib/contas';
import { AVISO_ANTERIOR_AO_AJUSTE, anteriorAoAjuste } from '@/lib/posicao';
import { AvatarCategoria } from '@/ui/AvatarCategoria';
import { Botao } from '@/ui/Botao';
import { SeletorCategoria } from '@/ui/Categorias';
import {
  EntradaLinha,
  EntradaValorLinha,
  GrupoCampos,
  Interruptor,
  Linha,
  SelecaoLinha,
} from '@/ui/Formulario';
import { cx } from '@/ui/classes';
import { Segmentado } from '@/ui/Segmentado';

import { useOferecerRegra } from './useTrocarCategoria';

type Props = {
  transacao: Transacao;
  contas: Conta[];
  mapa: MapaCategorias;
  aoConcluir: () => void;
};

type Patch = Esquemas['PatchedTransacaoRequest'];

/**
 * Edição de uma transação. Só os campos alterados vão no PATCH: assim a categoria só vira
 * "definida manualmente" quando o usuário realmente a troca. Numa parte de divisão, só
 * categoria, descrição e observação são editáveis (regra da API). Numa perna de
 * transferência (ex.: pagamento de fatura), tipo, categoria e "ignorar" são fixos; valor e
 * data valem para as duas pernas, e apagar remove as duas.
 */
export function EditarTransacao({ transacao: t, contas, mapa, aoConcluir }: Props) {
  const editar = useEditarTransacao(ERRO_NO_FORMULARIO);
  const apagar = useApagarTransacao(ERRO_NO_FORMULARIO);
  const avisar = useAvisar();
  const oferecerRegra = useOferecerRegra(mapa);
  const parte = Boolean(t.transacao_pai);
  const transferencia = Boolean(t.transferencia);
  const outraConta = contas.find((c) => c.id === t.transferencia_conta)?.nome;

  const [tipo, setTipo] = useState(t.tipo);
  const [valor, setValor] = useState<number | null>(t.valor_centavos);
  const [descricao, setDescricao] = useState(t.descricao);
  const [data, setData] = useState(t.data);
  const [conta, setConta] = useState(t.conta);
  const [categoria, setCategoria] = useState<string | null>(t.categoria ?? null);
  const [observacao, setObservacao] = useState(t.observacao ?? '');
  const [ignorada, setIgnorada] = useState(Boolean(t.ignorada));
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const escolhida = mapa.buscar(categoria);
  // A conta da transação aparece mesmo que tenha sido desativada.
  const opcoesConta = contasAtivas(contas).some((c) => c.id === t.conta)
    ? contasAtivas(contas)
    : [...contasAtivas(contas), ...contas.filter((c) => c.id === t.conta)];

  const trocarTipo = (novo: Transacao['tipo']) => {
    setTipo(novo);
    // Saída não pode ter categoria de receita.
    if (novo === 'saida' && escolhida?.tipo === 'receita') setCategoria(null);
  };

  const mudancas = (): Patch => {
    const p: Patch = {};
    if (descricao.trim() !== t.descricao) p.descricao = descricao.trim();
    if (!transferencia && categoria !== (t.categoria ?? null)) p.categoria = categoria;
    if (observacao !== (t.observacao ?? '')) p.observacao = observacao;
    if (parte) return p;
    if (valor !== null && valor !== t.valor_centavos) p.valor_centavos = valor;
    if (data !== t.data) p.data = data;
    if (conta !== t.conta) p.conta = conta;
    if (transferencia) return p;
    if (tipo !== t.tipo) p.tipo = tipo;
    if (ignorada !== Boolean(t.ignorada)) p.ignorada = ignorada;
    return p;
  };

  const salvar = async () => {
    setErro(null);
    if (!descricao.trim()) return setErro('A descrição não pode ficar vazia.');
    if (!parte && (valor === null || valor <= 0))
      return setErro('Informe um valor maior que zero.');
    const patch = mudancas();
    if (Object.keys(patch).length === 0) return aoConcluir();
    try {
      const salva = await editar.mutateAsync({ id: t.id, ...patch });
      aoConcluir();
      if (salva.sugestao_regra) oferecerRegra(salva.sugestao_regra);
      else avisar({ mensagem: 'Transação salva.' });
    } catch (e) {
      const campos = e instanceof ErroApi ? errosDeCampo(e.dados) : {};
      setErro(Object.values(campos)[0] ?? mensagemAmigavel(e));
    }
  };

  const confirmarExclusao = async () => {
    if (!confirmarApagar) return setConfirmarApagar(true);
    try {
      await apagar.mutateAsync(t.id);
      aoConcluir();
      avisar({ mensagem: transferencia ? 'Transferência apagada.' : 'Transação apagada.' });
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
      className="flex flex-col gap-4"
    >
      {parte && (
        <p className="rounded-campo bg-elevado px-4 py-3 text-xs text-secundario">
          Esta é uma parte de uma transação dividida: só dá para mudar categoria, descrição e
          observação.
        </p>
      )}
      {transferencia && (
        <p className="rounded-campo bg-elevado px-4 py-3 text-xs text-secundario">
          {t.tipo === 'saida' ? 'Transferência para' : 'Transferência de'}{' '}
          {outraConta ?? 'outra conta'}. Valor e data mudam nas duas contas, e apagar remove as
          duas. Não conta como despesa nem como receita.
        </p>
      )}
      {!parte && !transferencia && (
        <Segmentado
          rotulo="Tipo"
          fundo="fundo"
          valor={tipo}
          aoMudar={trocarTipo}
          opcoes={[
            { valor: 'saida', rotulo: 'Saída', tom: 'despesa' },
            { valor: 'entrada', rotulo: 'Entrada', tom: 'destaque' },
          ]}
        />
      )}
      <GrupoCampos>
        {!parte && (
          <Linha rotulo="Valor">
            {(id) => <EntradaValorLinha id={id} valor={valor} aoMudar={setValor} />}
          </Linha>
        )}
        <Linha rotulo="Descrição">
          {(id) => (
            <EntradaLinha
              id={id}
              value={descricao}
              maxLength={255}
              onChange={(e) => setDescricao(e.target.value)}
            />
          )}
        </Linha>
        <div className={cx('py-1', transferencia && 'hidden')}>
          <button
            type="button"
            onClick={() => setSeletorAberto(true)}
            className="flex min-h-12 w-full items-center justify-between gap-3 text-sm"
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
                <span className="text-base text-despesa">Escolher</span>
              )}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-secundario" />
            </span>
          </button>
        </div>
        {!parte && (
          <>
            <Linha rotulo="Data">
              {(id) => (
                <EntradaLinha
                  id={id}
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                />
              )}
            </Linha>
            <Linha rotulo="Conta">
              {(id) => (
                <SelecaoLinha id={id} value={conta} onChange={(e) => setConta(e.target.value)}>
                  {opcoesConta.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </SelecaoLinha>
              )}
            </Linha>
          </>
        )}
        <Linha rotulo="Observação">
          {(id) => (
            <EntradaLinha
              id={id}
              value={observacao}
              placeholder="Opcional"
              onChange={(e) => setObservacao(e.target.value)}
            />
          )}
        </Linha>
      </GrupoCampos>

      {!parte &&
        (data !== t.data || conta !== t.conta) &&
        anteriorAoAjuste(
          data,
          contas.find((c) => c.id === conta),
        ) && (
          <p role="note" className="rounded-campo bg-alerta/10 px-4 py-3 text-sm text-alerta">
            {AVISO_ANTERIOR_AO_AJUSTE}
          </p>
        )}

      {!parte && !transferencia && (
        <GrupoCampos>
          <Interruptor
            ligado={ignorada}
            aoMudar={setIgnorada}
            rotulo="Ignorar nas somas"
            descricao="Para transferências entre suas contas e pagamento de fatura. O saldo da conta continua mudando."
          />
        </GrupoCampos>
      )}

      {erro && (
        <p role="alert" className="rounded-campo bg-despesa/15 px-4 py-3 text-sm text-despesa">
          {erro}
        </p>
      )}
      <Botao type="submit" larguraTotal carregando={editar.isPending}>
        Salvar
      </Botao>
      {!parte && (
        <Botao
          variante={confirmarApagar ? 'perigo' : 'secundario'}
          larguraTotal
          icone={<Trash2 className="size-5" />}
          carregando={apagar.isPending}
          onClick={() => void confirmarExclusao()}
        >
          {confirmarApagar
            ? 'Toque de novo para apagar'
            : transferencia
              ? 'Apagar a transferência'
              : 'Apagar transação'}
        </Botao>
      )}

      <SeletorCategoria
        aberto={seletorAberto}
        aoFechar={() => setSeletorAberto(false)}
        mapa={mapa}
        tipo={tipo === 'saida' ? 'gasto' : 'todos'}
        selecionada={categoria}
        permitirNenhuma
        aoEscolher={(id) => {
          setCategoria(id);
          setSeletorAberto(false);
        }}
      />
    </form>
  );
}
