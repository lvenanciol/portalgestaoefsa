/**
 * PAINEL "ENTRADAS FORA DO PADRÃO" — bloco 3, 19/12/2026
 * ======================================================
 * O DONO:
 *   "seção no filtro 'faixa de cmv' para exibir entradas fora do padrão de
 *    preços e unidades (caso Rio 2)"
 *
 * O CASO QUE ORIGINOU
 *   Em 16/12/2026, na loja 8 (RIO 2), uma entrada de NF trocou a unidade do
 *   produto de CAIXA para UNIDADE. O custo unitário saltou ~10x:
 *     18421: R$ 9,49033  -> R$ 102,70861  (10,8x)
 *     18440: R$ 6,25583  -> R$ 150,14000  (24,0x)
 *     13632: R$ 2,04825  -> R$ 44,92000   (21,9x)
 *   A base registrou o valor novo; a carga do Estoque lia a função do ERP,
 *   que devolvia o valor antigo. O card do Estoque ficou R$ 28.051,11 abaixo
 *   do Inventário por semanas, e nada na tela dizia isso.
 *
 * A RÉGUA
 *   Salto de 3x entre dois lançamentos consecutivos do mesmo produto na mesma
 *   loja, comparando ALWAYS com o lançamento anterior — de qualquer data, não
 *   só do mês. O limite foi calibrado com 852 pares reais da loja 8:
 *   94,8% ficaram abaixo de 1,1x e ZERO acima de 3x (fora os casos reais).
 *
 * POR QUE NÃO REUSO O GridConfiguravel
 *   Mesmo motivo do PainelTodosSemCusto: são colunas que só existem nesta
 *   rota, e a grade de lojas o dono já personalizou. Tabela simples aqui.
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, AlertTriangle, Download } from 'lucide-react'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import pb from '@/lib/pocketbase/client'

type Salto = {
  codemp: number
  codprod: number
  data_ref: string
  custo_antes: number
  custo_depois: number
  razao: number
  qtd_antes?: number
  qtd_depois?: number
  variacao_pct?: number
}

/** nome da loja — o mesmo mapa que as outras telas do Casafruti usam */
const NOME_LOJA: Record<number, string> = {
  1: 'MARIZ E BARROS',
  3: 'BARRA DA TIJUCA',
  4: 'SIQUEIRA CAMPOS',
  6: 'ITAPARICA',
  7: 'RECREIO',
  8: 'RIO 2',
  9: 'CAMPOS',
  10: 'ARARUAMA',
  11: 'CD RJ',
  12: 'ICARAI',
  13: 'FREGUESIA',
  14: 'CONDE DE BONFIM',
}

function brl(v: number | null | undefined, casas = 5): string {
  if (v === null || v === undefined || isNaN(Number(v))) return '—'
  return Number(v).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })
}

/** data AAAA-MM-DD -> DD/MM/AAAA */
function dataBr(d: string): string {
  if (!d || d.length < 10) return d || '—'
  return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4)
}

export function PainelForaPadrao({
  ano,
  mes,
  meses,
  onFechar,
}: {
  ano: number
  mes: number
  meses: number
  onFechar: () => void
}) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [saltos, setSaltos] = useState<Salto[]>([])
  const [lojaAberta, setLojaAberta] = useState<number | null>(null)
  /** etapa NUMÉRICA da barra (BarraProgresso usa etapa/total, não pct) */
  const [etapaN, setEtapaN] = useState(0)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    setEtapaN(0)
    ;(async () => {
      try {
        const alvos: Array<{ ano: number; mes: number }> = []
        for (let i = 0; i < Math.max(1, meses); i++) {
          let a = ano
          let m = mes - i
          while (m < 1) {
            m += 12
            a -= 1
          }
          alvos.push({ ano: a, mes: m })
        }
        const todos: Salto[] = []
        for (let i = 0; i < alvos.length; i++) {
          const al = alvos[i]
          if (!vivo) return
          setEtapaN(i)
          const per = String(al.ano) + String(al.mes).padStart(2, '0')
          const r: any = await pb.send('/backend/v1/casafruti/custo-saltos?periodo=' + per, {
            method: 'GET',
          })
          for (const x of r?.saltos || []) todos.push(x)
        }
        todos.sort((a, b) => (b.razao || 0) - (a.razao || 0))
        if (vivo) {
          setSaltos(todos)
          setEtapaN(3)
        }
      } catch (e: any) {
        if (vivo) setErro(String(e?.message || e).slice(0, 160))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes, meses])

  /** N1: agrupado por loja, com o maior salto de cada uma */
  const porLoja = useMemo(() => {
    const m = new Map<number, { codemp: number; qtd: number; maior: number; itens: Salto[] }>()
    for (const s of saltos) {
      if (!m.has(s.codemp)) m.set(s.codemp, { codemp: s.codemp, qtd: 0, maior: 0, itens: [] })
      const g = m.get(s.codemp)!
      g.qtd++
      g.itens.push(s)
      if (s.razao > g.maior) g.maior = s.razao
    }
    return Array.from(m.values()).sort((a, b) => b.maior - a.maior)
  }, [saltos])

  function exportarCsv() {
    const cab = [
      'loja',
      'produto',
      'data',
      'custo_antes',
      'custo_depois',
      'razao',
      'variacao_pct',
      'qtd_antes',
      'qtd_depois',
    ]
    const linhas = [cab.join(';')]
    for (const s of saltos) {
      linhas.push(
        [
          s.codemp,
          s.codprod,
          s.data_ref,
          String(s.custo_antes).replace('.', ','),
          String(s.custo_depois).replace('.', ','),
          String(s.razao).replace('.', ','),
          String(s.variacao_pct ?? '').replace('.', ','),
          s.qtd_antes ?? '',
          s.qtd_depois ?? '',
        ].join(';'),
      )
    }
    const blob = new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'entradas-fora-do-padrao-' + ano + String(mes).padStart(2, '0') + '.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const loja = lojaAberta !== null ? porLoja.find((x) => x.codemp === lojaAberta) : null

  return (
    <div className="py-2">
      {/* ---------- cabeçalho ---------- */}
      <div className="flex items-center gap-2 mb-3">
        <button
          type="button"
          onClick={() => {
            if (lojaAberta !== null) {
              setLojaAberta(null)
              return
            }
            onFechar()
          }}
          className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px]"
          style={{ border: '1px solid #E5E7EB', background: '#fff' }}
        >
          <ArrowLeft size={14} />
          {lojaAberta !== null ? 'Lojas' : 'Voltar'}
        </button>
        <div className="flex items-center gap-1.5">
          <AlertTriangle size={15} style={{ color: '#B91C1C' }} />
          <span className="text-[13px] font-semibold" style={{ color: '#B91C1C' }}>
            Entradas fora do padrão
          </span>
        </div>
        <span className="text-[11px] text-gray-500">
          {lojaAberta === null
            ? porLoja.length + ' loja(s) · ' + saltos.length + ' entrada(s)'
            : NOME_LOJA[lojaAberta] || 'Loja ' + lojaAberta}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[10.5px] text-gray-400">
            salto &gt; 3x entre lançamentos consecutivos
          </span>
          <button
            type="button"
            onClick={exportarCsv}
            disabled={!saltos.length}
            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] disabled:opacity-40"
            style={{ border: '1px solid #E5E7EB', background: '#fff' }}
          >
            <Download size={14} />
            CSV
          </button>
        </div>
      </div>

      {carregando && (
        <BarraProgresso
          rotulo="Lendo entradas fora do padrão"
          etapa={etapaN}
          total={3}
          alturaMin={160}
        >
          {/**
           * NuvemCarregando exige `fonte` + `ativo`; sem eles o build quebra.
           * Aqui ela é só o pano de fundo do carregamento, então monto uma
           * fonte vazia — não há grade de lojas nesta seção para alimentar a
           * nuvem com percentual por nível.
           */}
          <NuvemCarregando
            ativo={carregando}
            alturaMin={110}
            fonte={{ campo: 'produto', url: '' } as any}
          />
        </BarraProgresso>
      )}

      {erro && (
        <div
          className="mt-2 p-2.5 rounded-lg text-[11.5px]"
          style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
        >
          {erro}
        </div>
      )}

      {!carregando && !erro && !saltos.length && (
        <div className="py-10 text-center text-[12px] text-gray-400">
          Nenhuma entrada fora do padrão no período. O custo de todos os produtos variou menos de 3x
          entre lançamentos.
        </div>
      )}

      {/* ---------- N1: por loja ---------- */}
      {!carregando && !erro && saltos.length > 0 && lojaAberta === null && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr style={{ background: '#F9FAFB' }}>
                <th className="text-left px-2 py-1.5 font-semibold">Loja</th>
                <th className="text-right px-2 py-1.5 font-semibold">Entradas</th>
                <th className="text-right px-2 py-1.5 font-semibold">Maior salto</th>
              </tr>
            </thead>
            <tbody>
              {porLoja.map((g) => (
                <tr
                  key={g.codemp}
                  className="cursor-pointer hover:bg-gray-50"
                  style={{ borderBottom: '1px solid #F3F4F6' }}
                  onClick={() => setLojaAberta(g.codemp)}
                >
                  <td className="px-2 py-1.5">
                    <span className="tabular-nums text-gray-500 mr-2">{g.codemp}</span>
                    {NOME_LOJA[g.codemp] || '—'}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{g.qtd}</td>
                  <td
                    className="px-2 py-1.5 text-right tabular-nums font-semibold"
                    style={{ color: g.maior >= 10 ? '#B91C1C' : '#B45309' }}
                  >
                    {g.maior.toFixed(2)}x
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: '#F9FAFB', borderTop: '2px solid #E5E7EB' }}>
                <td className="px-2 py-1.5 font-semibold">Total</td>
                <td className="px-2 py-1.5 text-right tabular-nums font-semibold">
                  {saltos.length}
                </td>
                <td className="px-2 py-1.5"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* ---------- N2: itens da loja ---------- */}
      {!carregando && !erro && loja && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr style={{ background: '#F9FAFB' }}>
                <th className="text-left px-2 py-1.5 font-semibold">Produto</th>
                <th className="text-left px-2 py-1.5 font-semibold">Data</th>
                <th className="text-right px-2 py-1.5 font-semibold">Custo antes</th>
                <th className="text-right px-2 py-1.5 font-semibold">Custo depois</th>
                <th className="text-right px-2 py-1.5 font-semibold">Qtd ant.</th>
                <th className="text-right px-2 py-1.5 font-semibold">Qtd dep.</th>
                <th className="text-right px-2 py-1.5 font-semibold">Salto</th>
              </tr>
            </thead>
            <tbody>
              {loja.itens.map((s, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #F3F4F6' }}>
                  <td className="px-2 py-1.5 tabular-nums">{s.codprod}</td>
                  <td className="px-2 py-1.5 tabular-nums text-gray-600">{dataBr(s.data_ref)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{brl(s.custo_antes)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{brl(s.custo_depois)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-500">
                    {s.qtd_antes ?? '—'}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-500">
                    {s.qtd_depois ?? '—'}
                  </td>
                  <td
                    className="px-2 py-1.5 text-right tabular-nums font-semibold"
                    style={{ color: s.razao >= 10 ? '#B91C1C' : '#B45309' }}
                  >
                    {s.razao.toFixed(2)}x
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
