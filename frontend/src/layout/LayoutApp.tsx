import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Outlet } from 'react-router';

import { useCategorias, useContas } from '@/api/consultas';
import { LIMITE_ESPERA_MS, atualizarTudo, esperarNoMaximo } from '@/api/sincronizacao';

import { BannerOffline } from '@/pwa/BannerOffline';

import { BarraInferior } from './BarraInferior';
import { IndicadorSincronizacao } from './IndicadorSincronizacao';
import { TelaRolavel } from './TelaRolavel';
import { usePrefetchAbas } from './usePrefetchAbas';

/** Telas logadas: só o conteúdo rola; a barra inferior com as 5 abas fica fixa embaixo. */
export function LayoutApp() {
  const cliente = useQueryClient();
  // Pré-carrega o que o lançamento rápido usa: ao tocar no "+", o formulário abre pronto e
  // o foco cai no valor no mesmo toque (no iPhone, só assim o teclado abre sozinho).
  useContas();
  useCategorias();
  // E o que as abas mostram, para a troca de aba já ter dados.
  usePrefetchAbas();
  // Puxar para atualizar: invalida tudo e refaz (o indicador some em até 4 s; o resto
  // continua em segundo plano, com o ponto de sincronização).
  const aoPuxar = useCallback(
    () => esperarNoMaximo(atualizarTudo(cliente), LIMITE_ESPERA_MS),
    [cliente],
  );
  return (
    <>
      <TelaRolavel
        topo={<BannerOffline />}
        rodape={<BarraInferior />}
        className="flex max-w-xl flex-col gap-3.5 pb-6"
        aoPuxar={aoPuxar}
      >
        <Outlet />
      </TelaRolavel>
      <IndicadorSincronizacao />
    </>
  );
}
