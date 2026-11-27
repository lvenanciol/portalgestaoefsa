import { useEffect, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Percent,
  Receipt,
  ShoppingCart,
  Store,
  Warehouse,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'

/**
 * DESEMPENHO CASAFRUTI — CARDS (27/11/2026)
 *
 * Origem: TGFCAB + TGFITE + TGFCUS (Sankhya nativo, nenhuma tabela AD_*).
 *
 * Regra do dono: o CONSOLIDADO considera SÓ AS LOJAS. O CD (que não vende a
 * consumidor, transfere) aparece em bloco próprio e como linha na lista —
 * somá-lo ao varejo distorcia ticket (R$ 3.200) e CMV (113%).
 */

interface Kpis {
  faturamento: number
  quantidade_kg: number
  preco_medio: number | null
  cupons: number
  ticket_medio: number | null
  cmv_valor: number
  cmv_parcial: number | null
  faturamento_aa: number
  cresc_aa: number | null
  cupons_aa: number | null
  lojas: number
  cds: number
  escopo?: string
}

interface LojaDes {
  codemp: number
  loja: string
  tipo: string
  faturamento: number
  quantidade: number
  preco_medio: number | null
  cupons: number
  ticket_medio: number | null
  custo: number
  cmv_parcial: number | null
  cresc_aa: number | null
}

interface CdResumo {
  faturamento: number
  cupons: number
  cmv_valor: number
  cmv_parcial: number | null
  ticket_medio: number | null
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  if (abs >= 1_000_000)
    return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mi`
  if (abs >= 1_000)
    return `R$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return brl(v)
}
const num = (v?: number | null, dec = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const pctTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

function Card({
  titulo,
  valor,
  sub,
  variacao,
  icon: Icon,
  cor,
}: {
  titulo: string
  valor: string
  sub?: string
  variacao?: number | null
  icon: any
  cor: string
}) {
  const positivo = variacao !== null && variacao !== undefined && variacao >= 0
  return (
    <div className="bg-white rounded-xl border p-3.5" style={{ borderColor: '#e5e7eb' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
            {titulo}
          </div>
          <div className="text-[17px] font-bold text-gray-900 mt-0.5 tabular-nums leading-tight">
            {valor}
          </div>
        </div>
        <span
          className="inline-flex items-center justify-center h-7 w-7 rounded-lg shrink-0"
          style={{ background: cor + '18', color: cor }}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      {(sub || (variacao !== null && variacao !== undefined)) && (
        <div className="flex items-center gap-1.5 mt-1.5 text-[10.5px]">
          {variacao !== null && variacao !== undefined && (
            <span
              className="inline-flex items-center gap-0.5 font-semibold tabular-nums"
              style={{ color: positivo ? '#047857' : '#b91c1c' }}
            >
              {positivo ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {positivo ? '+' : ''}
              {variacao.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
            </span>
          )}
          {sub && <span className="text-gray-400">{sub}</span>}
        </div>
      )}
    </div>
  )
}

export function DesempenhoCasafruti({ ano, mes }: { ano: number; mes: number }) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)

  const carregar = async (forcar = false) => {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send(
        `/backend/v1/casafruti/desempenho?ano=${ano}&mes=${mes}${forcar ? '&forcar=1' : ''}`,
        { method: 'GET' },
      )) as any
      setDados(r)
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano, mes])

  if (carregando && !dados)
    return (
      <div className="bg-white rounded-xl border p-5" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-center gap-2 text-gray-500 text-[12px]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Calculando o desempenho das lojas (TGFCAB + TGFITE + TGFCUS)…
          <span className="text-gray-400">a primeira abertura pode levar ~1 min</span>
        </div>
      </div>
    )

  if (erro && !dados)
    return (
      <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
        <div className="flex items-start gap-2 text-[12px] text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>Desempenho Casafruti: {erro}</span>
        </div>
      </div>
    )

  const k: Kpis | null = dados?.kpis || null
  const cd: CdResumo | null = dados?.cd_resumo || null
  const lojas: LojaDes[] = dados?.lojas || []
  const cacheHit = dados?.cache?.hit

  return (
    <div className="space-y-3">
      {/* KPIs — SOMENTE LOJAS */}
      {k && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5">
          <Card
            titulo="Faturamento"
            valor={brlMil(k.faturamento)}
            variacao={k.cresc_aa}
            sub="A.A."
            icon={DollarSign}
            cor="#14532d"
          />
          <Card
            titulo="CMV"
            valor={pctTxt(k.cmv_parcial)}
            sub={brlMil(k.cmv_valor)}
            icon={Percent}
            cor="#b45309"
          />
          <Card
            titulo="Cupons"
            valor={num(k.cupons)}
            variacao={k.cupons_aa}
            sub="A.A."
            icon={Receipt}
            cor="#1d4ed8"
          />
          <Card
            titulo="Ticket médio"
            valor={brl(k.ticket_medio)}
            sub="por cupom"
            icon={ShoppingCart}
            cor="#7c3aed"
          />
          <Card
            titulo="Preço médio"
            valor={brl(k.preco_medio)}
            sub={num(k.quantidade_kg, 0) + ' un/kg'}
            icon={TrendingUp}
            cor="#0f766e"
          />
        </div>
      )}

      {/* Faixa de escopo + CD isolado */}
      <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-gray-500">
        <span className="inline-flex items-center gap-1">
          <Store className="h-3 w-3" />
          {k?.lojas || 0} lojas no consolidado
        </span>
        {cd && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
            style={{ background: '#eff6ff', color: '#1d4ed8' }}
          >
            <Warehouse className="h-3 w-3" />
            CD fora do consolidado: {brlMil(cd.faturamento)} · CMV {pctTxt(cd.cmv_parcial)}
          </span>
        )}
        <button
          type="button"
          onClick={() => void carregar(true)}
          className="inline-flex items-center gap-1 underline hover:text-gray-700"
        >
          <RefreshCw className="h-3 w-3" />
          {cacheHit ? 'Recalcular' : 'Atualizar'}
        </button>
      </div>

      {/* Lista de empresas */}
      {lojas.length > 0 && (
        <div
          className="bg-white rounded-xl border overflow-hidden"
          style={{ borderColor: '#e5e7eb' }}
        >
          <table className="w-full text-[11.5px]" style={{ tableLayout: 'fixed' }}>
            <thead className="bg-gray-50">
              <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                <th
                  className="text-left px-3 py-2 font-semibold text-gray-600"
                  style={{ width: '6%' }}
                >
                  Cód
                </th>
                <th
                  className="text-left px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '24%' }}
                >
                  Empresa
                </th>
                <th
                  className="text-center px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '8%' }}
                >
                  Tipo
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '14%' }}
                >
                  Faturamento
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  Cupons
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '11%' }}
                >
                  Ticket
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '11%' }}
                >
                  CMV
                </th>
                <th
                  className="text-right px-3 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  A.A.
                </th>
              </tr>
            </thead>
            <tbody>
              {lojas.map((l) => (
                <tr key={l.codemp} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td className="px-3 py-1.5 text-gray-500 tabular-nums">{l.codemp}</td>
                  <td className="px-2 py-1.5 text-gray-900 font-medium truncate">{l.loja}</td>
                  <td className="px-2 py-1.5 text-center">
                    <span
                      className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold"
                      style={
                        l.tipo === 'CD'
                          ? { background: '#eff6ff', color: '#1d4ed8' }
                          : { background: '#f0fdf4', color: '#14532d' }
                      }
                    >
                      {l.tipo}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                    {brl(l.faturamento)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">
                    {num(l.cupons)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">
                    {brl(l.ticket_medio)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                    {pctTxt(l.cmv_parcial)}
                  </td>
                  <td
                    className="px-3 py-1.5 text-right tabular-nums font-semibold"
                    style={{
                      color:
                        l.cresc_aa === null ? '#9ca3af' : l.cresc_aa >= 0 ? '#047857' : '#b91c1c',
                    }}
                  >
                    {l.cresc_aa === null
                      ? '—'
                      : (l.cresc_aa >= 0 ? '+' : '') +
                        l.cresc_aa.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) +
                        '%'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="text-[10px] text-gray-400">
        Fonte: TGFCAB.VLRNOTA · TGFITE.QTDNEG · TGFCUS.CUSMED — sem tabelas AD_*. Consolidad​o
        somente lojas (TOP 1154); o CD entra como linha própria.
      </div>
    </div>
  )
}
