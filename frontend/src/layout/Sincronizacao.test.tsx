import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react';

import { useApagarRegra } from '@/api/mutacoes';
import { ERRO_NO_FORMULARIO } from '@/api/sincronizacao';
import { RespostaFalsa, apiFalsa } from '@/test/apiFalsa';
import { renderizarRotas } from '@/test/utils';

import { IndicadorSincronizacao } from './IndicadorSincronizacao';

function Apagar({ tratado = false }: { tratado?: boolean }) {
  const apagar = useApagarRegra(tratado ? ERRO_NO_FORMULARIO : undefined);
  return (
    <button
      type="button"
      onClick={() => {
        apagar.mutate('r1', { onError: () => undefined });
      }}
    >
      Apagar
    </button>
  );
}

describe('aviso de falha ao gravar', () => {
  it('erro da API sem tratamento na tela: aviso vermelho global', async () => {
    apiFalsa({
      'DELETE /api/v1/regras/:id/': () => new RespostaFalsa(409, { detail: 'Regra em uso.' }),
    });
    renderizarRotas([{ path: '/', element: <Apagar /> }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi salvo. Regra em uso.');
  });

  it('sem conexão: o aviso aparece mesmo quando o formulário trata o erro', async () => {
    apiFalsa({
      'DELETE /api/v1/regras/:id/': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderizarRotas([{ path: '/', element: <Apagar tratado /> }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Sem conexão: nada foi salvo/);
  });
});

function Buscando() {
  useQuery({ queryKey: ['lento'], queryFn: () => new Promise(() => undefined) });
  return <IndicadorSincronizacao />;
}

describe('indicador de sincronização', () => {
  it('aparece só quando uma busca passa de 300 ms', async () => {
    renderizarRotas([{ path: '/', element: <Buscando /> }]);
    expect(screen.queryByRole('progressbar', { name: 'Sincronizando' })).not.toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: 'Sincronizando' })).toBeInTheDocument();
  });
});
