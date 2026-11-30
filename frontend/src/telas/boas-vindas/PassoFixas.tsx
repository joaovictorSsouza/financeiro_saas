import { Banknote, House, Lightbulb, Plus, Smartphone, Wifi } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { useRecorrencias } from '@/api/consultas';
import { formatarCentavos } from '@/lib/dinheiro';
import { Botao } from '@/ui/Botao';
import { ItemLista, Lista } from '@/ui/Lista';
import { Sheet } from '@/ui/Sheet';

import { FormRecorrencia, type PredefinicaoRecorrencia } from '../contas-do-mes/FormRecorrencia';
import { Atalho, LayoutBoasVindas } from './LayoutBoasVindas';

const ATALHOS: { rotulo: string; icone: ReactNode; predefinicao: PredefinicaoRecorrencia }[] = [
  {
    rotulo: 'Salário',
    icone: <Banknote className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'receita', nome: 'Salário', categoria: 'Salário' },
  },
  {
    rotulo: 'Aluguel',
    icone: <House className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'conta', nome: 'Aluguel', categoria: 'Moradia' },
  },
  {
    rotulo: 'Luz',
    icone: <Lightbulb className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'conta', nome: 'Conta de luz', categoria: 'Moradia' },
  },
  {
    rotulo: 'Internet',
    icone: <Wifi className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'conta', nome: 'Internet', categoria: 'Moradia' },
  },
  {
    rotulo: 'Celular',
    icone: <Smartphone className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'conta', nome: 'Celular', categoria: 'Assinaturas' },
  },
  {
    rotulo: 'Outra',
    icone: <Plus className="size-6" strokeWidth={1.8} />,
    predefinicao: { tipo: 'conta' },
  },
];

/** Primeiro acesso, passo 2 (opcional): salário e contas fixas. */
export function PassoFixas() {
  const navegar = useNavigate();
  const { data: recorrencias = [] } = useRecorrencias();
  const [predefinicao, setPredefinicao] = useState<PredefinicaoRecorrencia | null>(null);
  const concluir = () => void navegar('/', { replace: true });

  return (
    <LayoutBoasVindas
      passo={2}
      titulo="Salário e contas fixas"
      descricao="Cadastre o que entra e sai todo mês. O app mostra o que falta pagar e prevê o saldo do fim do mês. Dá para fazer depois, na aba Contas."
      rodape={
        <>
          <Botao larguraTotal onClick={concluir}>
            {recorrencias.length > 0 ? 'Concluir' : 'Pular por agora'}
          </Botao>
          <Botao
            variante="fantasma"
            tamanho="normal"
            larguraTotal
            onClick={() => void navegar('/boas-vindas')}
          >
            Voltar para as contas
          </Botao>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-2.5">
        {ATALHOS.map((atalho) => (
          <Atalho
            key={atalho.rotulo}
            rotulo={atalho.rotulo}
            icone={atalho.icone}
            onClick={() => setPredefinicao(atalho.predefinicao)}
          />
        ))}
      </div>

      {recorrencias.length > 0 && (
        <>
          <h2 className="px-1 text-xs text-secundario">Cadastradas</h2>
          <Lista aria-label="Contas e receitas fixas cadastradas">
            {recorrencias.map((r) => (
              <ItemLista
                key={r.id}
                titulo={r.nome}
                subtitulo={`${r.tipo === 'receita' ? 'Receita' : 'Conta'} · todo dia ${r.dia_do_mes}`}
                fim={
                  <span
                    className={`num text-sm font-semibold ${r.tipo === 'receita' ? 'text-destaque' : ''}`}
                  >
                    {formatarCentavos(r.valor_previsto_centavos)}
                  </span>
                }
              />
            ))}
          </Lista>
        </>
      )}

      <Sheet
        aberto={predefinicao !== null}
        aoFechar={() => setPredefinicao(null)}
        titulo={predefinicao?.tipo === 'receita' ? 'Receita fixa' : 'Conta fixa'}
      >
        {predefinicao && (
          <FormRecorrencia
            key={JSON.stringify(predefinicao)}
            predefinicao={predefinicao}
            aoConcluir={() => setPredefinicao(null)}
          />
        )}
      </Sheet>
    </LayoutBoasVindas>
  );
}
