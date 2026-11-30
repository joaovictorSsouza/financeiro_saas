import { useState } from 'react';

import { useAnalises, type PeriodoAnalise } from '@/api/consultas';
import { useAvisar } from '@/estado/contextoAvisos';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { useMes } from '@/estado/useMes';
import type { Assinatura, CategoriaAnalise } from '@/lib/analises';
import { COR_SEM_CATEGORIA } from '@/lib/categorias';
import { formatarCentavos } from '@/lib/dinheiro';
import { mesDaData, rotuloMes, rotuloMesCurto } from '@/lib/mes';
import { Cabecalho } from '@/ui/Cabecalho';
import { EstadoConsulta } from '@/ui/Estados';
import { BarrasCategoria } from '@/ui/Graficos';
import { MesSeletor } from '@/ui/MesSeletor';
import { Segmentado } from '@/ui/Segmentado';
import { Sheet } from '@/ui/Sheet';

import { FormRecorrencia } from '../contas-do-mes/FormRecorrencia';
import {
  CartaoAssinaturas,
  CartaoCategorias,
  CartaoMaioresGastos,
  CartaoOndeMaisGasto,
  CartaoResumo,
} from './Cartoes';

const PERIODOS: { valor: PeriodoAnalise; rotulo: string }[] = [
  { valor: 'mes', rotulo: 'Mês' },
  { valor: '6meses', rotulo: '6 meses' },
  { valor: 'ano', rotulo: 'Ano' },
];

/**
 * Aba Análises (docs/design/telas/Analises.dc.html): o período termina no mês selecionado.
 * Só o gasto realizado (agendadas ficam de fora); tudo é calculado no backend.
 */
export function Analises() {
  const { mes } = useMes();
  const [periodo, setPeriodo] = useState<PeriodoAnalise>('mes');
  const consulta = useAnalises(periodo, mes);
  const { mapa } = useMapaCategorias();
  const avisar = useAvisar();
  const [evolucao, setEvolucao] = useState<CategoriaAnalise | null>(null);
  const [assinatura, setAssinatura] = useState<Assinatura | null>(null);

  return (
    <>
      <Cabecalho
        titulo="Análises"
        direita={
          <Segmentado
            rotulo="Período"
            opcoes={PERIODOS}
            valor={periodo}
            aoMudar={setPeriodo}
            className="shrink-0"
          />
        }
      />
      <MesSeletor compacto className="self-start" />
      <EstadoConsulta consulta={consulta}>
        {(analises) => (
          <>
            <CartaoResumo analises={analises} />
            <CartaoCategorias analises={analises} mapa={mapa} aoAbrir={setEvolucao} />
            <CartaoAssinaturas analises={analises} aoTransformar={setAssinatura} />
            <CartaoOndeMaisGasto analises={analises} />
            <CartaoMaioresGastos analises={analises} mapa={mapa} />
          </>
        )}
      </EstadoConsulta>

      <Sheet
        aberto={evolucao !== null}
        aoFechar={() => setEvolucao(null)}
        titulo={evolucao ? `Evolução de ${evolucao.nome}` : ''}
      >
        {evolucao && consulta.data && (
          <div className="flex flex-col gap-4 pb-2">
            <BarrasCategoria
              rotulo={`Gasto mensal em ${evolucao.nome}`}
              cor={evolucao.categoria ? mapa.cor(evolucao.categoria) : COR_SEM_CATEGORIA}
              pontos={evolucao.evolucao.map((p) => {
                const chave = mesDaData(p.mes);
                return {
                  chave,
                  rotulo: rotuloMesCurto(chave).slice(0, 1).toUpperCase(),
                  valor: p.total_centavos,
                  noPeriodo: p.mes >= consulta.data.inicio && p.mes <= consulta.data.fim,
                  descricao: `${rotuloMes(chave)}: ${formatarCentavos(p.total_centavos)}`,
                };
              })}
            />
            <ul className="flex flex-col divide-y divide-divisoria text-sm">
              {[...evolucao.evolucao].reverse().map((p) => (
                <li key={p.mes} className="flex min-h-10 items-center justify-between gap-3">
                  <span className="text-secundario">{rotuloMes(mesDaData(p.mes))}</span>
                  <span className="num">{formatarCentavos(p.total_centavos)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Sheet>

      <Sheet
        aberto={assinatura !== null}
        aoFechar={() => setAssinatura(null)}
        titulo="Nova conta fixa"
      >
        {assinatura && (
          <FormRecorrencia
            key={assinatura.chave}
            predefinicao={{
              tipo: 'conta',
              nome: assinatura.nome,
              valor: assinatura.valor_mensal_centavos,
              dia: assinatura.dia_do_mes,
              categoriaId: assinatura.categoria,
              contaPadrao: assinatura.conta,
            }}
            aoConcluir={() => {
              avisar({ mensagem: 'Conta fixa cadastrada. Ela já aparece nas contas do mês.' });
              setAssinatura(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
