import { Download, Share } from 'lucide-react';
import { useState } from 'react';

import { mensagemAmigavel } from '@/api/erros';
import { useMes } from '@/estado/useMes';
import { hojeISO } from '@/lib/datas';
import {
  baixarCsv,
  entregarArquivo,
  podeCompartilhar,
  type PeriodoExportacao,
} from '@/lib/exportacao';
import { ehMes, type Mes } from '@/lib/mes';
import { Botao } from '@/ui/Botao';
import { EntradaLinha, GrupoCampos, Linha } from '@/ui/Formulario';
import { Segmentado } from '@/ui/Segmentado';

type Modo = 'mes' | 'intervalo';

/**
 * Exportar as transações em CSV (gerado no backend). Em dois toques: "Gerar arquivo" busca
 * o CSV; "Compartilhar" abre a folha do iPhone (o Safari só permite isso direto no toque,
 * não depois de esperar a rede). Sem Web Share API, baixa o arquivo.
 */
export function ExportarCsv() {
  const { mes: mesGlobal } = useMes();
  const [modo, setModo] = useState<Modo>('mes');
  const [mes, setMes] = useState<Mes>(mesGlobal);
  const [inicio, setInicio] = useState(`${mesGlobal}-01`);
  const [fim, setFim] = useState(hojeISO);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const periodoValido = modo === 'mes' ? ehMes(mes) : Boolean(inicio && fim && inicio <= fim);

  const gerar = async () => {
    if (!periodoValido) {
      setErro(modo === 'mes' ? 'Escolha o mês.' : 'O fim deve ser depois do início.');
      return;
    }
    setErro(null);
    setGerando(true);
    try {
      const periodo: PeriodoExportacao = modo === 'mes' ? { mes } : { inicio, fim };
      setArquivo(await baixarCsv(periodo));
    } catch (e) {
      setErro(mensagemAmigavel(e));
    } finally {
      setGerando(false);
    }
  };

  const entregar = async (pronto: File) => {
    try {
      await entregarArquivo(pronto);
    } catch (e) {
      setErro(mensagemAmigavel(e));
    }
  };

  const mudou = () => setArquivo(null);

  return (
    <div className="flex flex-col gap-4 pb-2">
      <p className="text-sm text-secundario">
        Data, descrição, categoria, conta, tipo e valor, num arquivo que abre no Numbers e no Excel.
      </p>
      <Segmentado
        rotulo="Período"
        fundo="fundo"
        opcoes={[
          { valor: 'mes', rotulo: 'Mês' },
          { valor: 'intervalo', rotulo: 'Intervalo' },
        ]}
        valor={modo}
        aoMudar={(novo) => {
          setModo(novo);
          mudou();
        }}
      />
      <GrupoCampos>
        {modo === 'mes' ? (
          <Linha rotulo="Mês">
            {(id) => (
              <EntradaLinha
                id={id}
                type="month"
                value={mes}
                onChange={(e) => {
                  setMes(e.target.value as Mes);
                  mudou();
                }}
              />
            )}
          </Linha>
        ) : (
          <>
            <Linha rotulo="De">
              {(id) => (
                <EntradaLinha
                  id={id}
                  type="date"
                  value={inicio}
                  onChange={(e) => {
                    setInicio(e.target.value);
                    mudou();
                  }}
                />
              )}
            </Linha>
            <Linha rotulo="Até">
              {(id) => (
                <EntradaLinha
                  id={id}
                  type="date"
                  value={fim}
                  onChange={(e) => {
                    setFim(e.target.value);
                    mudou();
                  }}
                />
              )}
            </Linha>
          </>
        )}
      </GrupoCampos>
      {erro && (
        <p role="alert" className="text-sm text-despesa">
          {erro}
        </p>
      )}
      {arquivo ? (
        <div className="flex flex-col gap-2">
          <p className="truncate text-center text-sm text-secundario">{arquivo.name}</p>
          <Botao
            larguraTotal
            icone={
              podeCompartilhar(arquivo) ? (
                <Share className="size-5" />
              ) : (
                <Download className="size-5" />
              )
            }
            onClick={() => void entregar(arquivo)}
          >
            {podeCompartilhar(arquivo) ? 'Compartilhar arquivo' : 'Baixar arquivo'}
          </Botao>
        </div>
      ) : (
        <Botao larguraTotal carregando={gerando} onClick={() => void gerar()}>
          Gerar arquivo
        </Botao>
      )}
    </div>
  );
}
