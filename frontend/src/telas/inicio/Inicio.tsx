import { useQuery } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { Link } from 'react-router';

import { consultas, useMe } from '@/api/consultas';
import { useMes } from '@/estado/useMes';
import { useMapaCategorias } from '@/estado/useMapaCategorias';
import { saudacao } from '@/lib/datas';
import { Carregando, Erro, Esmaecido, Esqueleto, TelaOffline } from '@/ui/Estados';
import { classesCabecalhoFixo, cx } from '@/ui/classes';
import { MesSeletor } from '@/ui/MesSeletor';

import {
  CartaoAlertas,
  CartaoEvolucao,
  CartaoGastosPorCategoria,
  CartaoMaioresGastos,
  CartaoOrcamentos,
  CartaoProximasContas,
  CartoesReceitasDespesas,
} from './Cartoes';
import { CartaoFimDoMes, FaixaProximosMeses } from './FimDoMes';

/**
 * Dashboard (docs/design/telas/Main.dc.html) a partir de /dashboard/resumo/ e
 * /dashboard/evolucao/. O que depende da Pluggy (última sincronização, conexões) fica de fora.
 */
export function Inicio() {
  const { mes, definirMes } = useMes();
  const { data: eu } = useMe();
  const resumo = useQuery(consultas.resumo(mes));
  const evolucao = useQuery(consultas.evolucao(mes));
  const { mapa } = useMapaCategorias();
  const primeiroNome = eu?.nome?.trim().split(/\s+/)[0];

  let conteudo;
  if (resumo.isError) {
    conteudo = <Erro erro={resumo.error} aoTentarDeNovo={() => void resumo.refetch()} />;
  } else if (!resumo.isSuccess) {
    conteudo =
      resumo.fetchStatus === 'paused' ? (
        <TelaOffline />
      ) : (
        <div role="status" aria-label="Carregando o painel" className="flex flex-col gap-3.5">
          <Esqueleto className="h-[172px] rounded-destaque" />
          <div className="grid grid-cols-2 gap-2.5">
            <Esqueleto className="h-24" />
            <Esqueleto className="h-24" />
          </div>
          <Esqueleto className="h-44" />
        </div>
      );
  } else {
    const dados = resumo.data;
    conteudo = (
      <Esmaecido ativo={resumo.isPlaceholderData}>
        <CartaoFimDoMes resumo={dados} mes={mes} />
        <FaixaProximosMeses resumo={dados} aoEscolher={definirMes} />
        <CartaoAlertas alertas={dados.alertas} />
        <CartoesReceitasDespesas resumo={dados} mes={mes} />
        <CartaoGastosPorCategoria resumo={dados} mapa={mapa} />
        <CartaoProximasContas contas={dados.proximas_contas} />
        <CartaoOrcamentos orcamentos={dados.orcamentos} mapa={mapa} />
        {evolucao.isSuccess ? (
          <CartaoEvolucao meses={evolucao.data} mes={mes} />
        ) : evolucao.isError ? null : (
          <Carregando linhas={1} />
        )}
        <CartaoMaioresGastos gastos={dados.maiores_gastos} mapa={mapa} />
      </Esmaecido>
    );
  }

  return (
    <>
      <header className={cx(classesCabecalhoFixo, 'flex items-center justify-between px-1')}>
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] text-secundario">
            {saudacao()}
            {primeiroNome ? `, ${primeiroNome}` : ''}
          </span>
          <MesSeletor />
        </div>
        <Link
          to="/ajustes"
          aria-label="Ajustes e minhas contas"
          className="inline-flex size-11 items-center justify-center rounded-full bg-cartao text-texto"
        >
          <Settings aria-hidden className="size-5" strokeWidth={1.8} />
        </Link>
      </header>
      {conteudo}
    </>
  );
}
