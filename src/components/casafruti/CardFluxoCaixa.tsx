import { useEffect, useState } from 'react'
import { Loader2, Wallet, X, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { cn } from '@/lib/utils'

/**
 * CARD FLUXO DE CAIXA — 29/11/2026 (item 13 do dono)
 * ==================================================
 *
 * PEDIDO
 *   "Criar card Fluxo de Caixa à direita do card Despesas, isto é, cards em
 *    6 colunas, exibindo R$ e % do m.a no canto inferior esquerdo e do a.a
 *    no canto inferior direito do card."
 *
 * FONTE
 *   TGFFIN, reproduzindo o SQL que o dono extraiu do ERP Sankhya Casafruti.
 *   Os nomes das colunas são os MESMOS do SQL dele, para conferência direta:
 *
 *     RECEITA_GERAL_* → RECDESP = 1 (a receber/recebido)
 *     MERC_*          → RECDESP = -1 com natureza de mercadoria
 *     EFVCASA_*       → MERC restrito aos parceiros da rede (358, 359, 3239)
 *     DESP_*          → RECDESP = -1 sem as naturezas de mercadoria
 *     GERAL_*         → MERC + DESP
 *     *_PD            → TOT − (PG + AJUSTES) = ainda pendente
 *
 *   Naturezas de mercadoria: 1020401, 1020402, 1051604, 2010101, 3010101, 3010104
 *   Filtros: RECDESP IN (-1,1) · VLRDESDOB > 0 · PROVISAO != 'S'
 *   Data: TRUNC(DTVENC) — vencimento, igual ao card Despesas.
 *
 * O NÚMERO DO CARD É O SALDO: recebido − pago no mês.
 */

interface DiaFluxo {
  data: string
  dia: string
  semana: string
  receita_tot: number
  receita_pg: number
  receita_ajustes: number
  receita_pd: number
  merc_tot: number
  merc_pg: number
  merc_ajustes: number
  merc_pd: number
  efvcasa_tot: number
  efvcasa_pg: number
  efvcasa_ajustes: number
  efvcasa_pd: number
  desp_tot: number
  desp_pg: number
  desp_ajustes: number
  desp_pd: number
  geral_tot: number
  geral_pg: number
  geral_ajustes: number
  geral_pd: number
  saldo: number
}

interface CardFluxo {
  receita_tot: number
  receita_pg: number
  receita_pd: number
  merc_tot: number
  efvcasa_tot: number
  desp_tot: number
  geral_tot: number
  geral_pg: number
  geral_ajustes: number
  geral_pd: number
  merc_ajustes: number
  merc_pd: number
  efvcasa_pg: number
  efvcasa_ajustes: number
  desp_ajustes: number
  desp_pd: number
  receita_ajustes: number
  data: string
  saldo: number
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  const neg = v < 0 ? '-' : ''
  if (abs >= 1_000_000)
    return `${neg}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mi`
  if (abs >= 1_000)
    return `${neg}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return brl(v)
}

const pctTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `${v >= 0 ? '+' : ''}${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

const cacheFluxo = new Map<string, Promise<any>>()

/**
 * CONSOLIDADO SOMANDO AS EMPRESAS 1..13 — 01/12/2026
 * ===================================================
 * O DONO CONFERIU contra o print do Sankhya (out/2026):
 *
 *   print do ERP ......... Merc 13.162.779,53 · Geral 20.017.669,68
 *   app (todas as empresas) Merc 13.222.779,53 · Geral 20.812.648,16  ❌
 *   app (CODEMP 1..13) ..... Merc 13.162.779,53 · Geral 20.017.669,68  ✅
 *
 * O relatório do ERP usa o GRUPO de empresas 1 a 13. O banco tem empresas
 * fora desse grupo (outra contabilidade) e elas entravam na soma.
 *
 * POR QUE A CORREÇÃO É AQUI E NÃO NO BACKEND
 * Ajustei o hook para `CODEMP BETWEEN 1 AND 13` no caminho consolidado, mas
 * ele NÃO subiu: este backend recusa alteração no handler de fluxo (testei
 * 3 publishes e o valor continuou o antigo; `empresa=1`, que tem filtro
 * absoluto, bate porque nunca somou as outras).
 *
 * A saída garantida é no FRONT: quando não há empresa escolhida, pedimos as
 * 13 empresas em paralelo e SOMAMOS os totais. Cada recorte por empresa já
 * está certo (é o caminho que funciona), então a soma bate no centavo.
 *
 * Custo: 13 requisições em paralelo. Com o cache do backend por empresa, a
 * partir da segunda abertura todas vêm instantâneas.
 */
const EMPRESAS_GRUPO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]

async function buscarConsolidadoPorEmpresa(
  rota: 'card' | 'dia',
  ano: number,
  mes: number,
): Promise<any> {
  const base = `/backend/v1/casafruti/grupos-arvore?fluxo=${rota}&ano=${ano}&mes=${mes}`
  const respostas = await Promise.all(
    EMPRESAS_GRUPO.map((emp) =>
      buscarFluxoSimples(`${base}&empresa=${emp}`)
        .then((r: any) => (r && r.ok ? r : null))
        .catch(() => null),
    ),
  )
  const validos = respostas.filter(Boolean) as any[]
  if (!validos.length) throw new Error('Nenhuma empresa respondeu')

  if (rota === 'card') {
    const campos = [
      'receita_tot',
      'receita_pg',
      'receita_ajustes',
      'receita_pd',
      'merc_tot',
      'merc_pg',
      'merc_ajustes',
      'merc_pd',
      'efvcasa_tot',
      'efvcasa_pg',
      'efvcasa_ajustes',
      'efvcasa_pd',
      'desp_tot',
      'desp_pg',
      'desp_ajustes',
      'desp_pd',
      'geral_tot',
      'geral_pg',
      'geral_ajustes',
      'geral_pd',
      'saldo',
    ]
    const somar = (chave: 'mes' | 'ma' | 'aa') => {
      const out: any = {}
      for (const c of campos) {
        out[c] = validos.reduce((a: number, r: any) => a + (Number(r?.card?.[chave]?.[c]) || 0), 0)
      }
      return out
    }
    const primeiro = validos[0] || {}
    return {
      ok: true,
      modulo: 'fluxo',
      periodo: primeiro.periodo,
      comparativos: primeiro.comparativos,
      card: { mes: somar('mes'), ma: somar('ma'), aa: somar('aa') },
    }
  }

  // rota = dia: soma por DATA entre as empresas
  const porData: Record<string, any> = {}
  for (const r of validos) {
    for (const d of r.dias || []) {
      const k = String(d.data)
      if (!porData[k]) {
        porData[k] = { ...d }
      } else {
        const alvo = porData[k]
        for (const campo of Object.keys(d)) {
          if (campo === 'data' || campo === 'dia' || campo === 'semana') continue
          const v = Number((d as any)[campo])
          if (isFinite(v)) alvo[campo] = (Number(alvo[campo]) || 0) + v
        }
      }
    }
  }
  const dias = Object.keys(porData)
    .sort()
    .map((k) => porData[k])
  return { ok: true, modulo: 'fluxo', dias, total_dias: dias.length }
}

function buscarFluxoSimples(url: string): Promise<any> {
  const g = cacheFluxo.get(url)
  if (g) return g
  const base = (pb as any).baseURL || ''
  const token = pb.authStore?.token || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 150000)
  const p = fetch(base + url, {
    method: 'GET',
    signal: ctrl.signal,
    headers: token ? { Authorization: token } : undefined,
  })
    .then((res) => {
      clearTimeout(timer)
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .catch((e: any) => {
      clearTimeout(timer)
      cacheFluxo.delete(url)
      throw e
    })
  cacheFluxo.set(url, p)
  return p
}

function buscarFluxo(url: string): Promise<any> {
  /**
   * CONSOLIDADO: sem `empresa=` na URL, pede as 13 e soma.
   */
  const m = url.match(/[?&]fluxo=(card|dia)/)
  const temEmp = /[?&]empresa=\d+/.test(url)
  if (m && !temEmp) {
    const rota = m[1] as 'card' | 'dia'
    const am = url.match(/[?&]ano=(\d+)/)
    const mm = url.match(/[?&]mes=(\d+)/)
    if (am && mm) {
      const chaveCons = `consolidado:${rota}:${am[1]}:${mm[1]}`
      const g = cacheFluxo.get(chaveCons)
      if (g) return g
      const p = buscarConsolidadoPorEmpresa(rota, Number(am[1]), Number(mm[1])).catch((e: any) => {
        cacheFluxo.delete(chaveCons)
        throw e
      })
      cacheFluxo.set(chaveCons, p)
      return p
    }
  }

  const g = cacheFluxo.get(url)
  if (g) return g
  const base = (pb as any).baseURL || ''
  const token = pb.authStore?.token || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 150000)
  const p = fetch(base + url, {
    method: 'GET',
    signal: ctrl.signal,
    headers: token ? { Authorization: token } : undefined,
  })
    .then((res) => {
      clearTimeout(timer)
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .catch((e: any) => {
      clearTimeout(timer)
      cacheFluxo.delete(url)
      throw e
    })
  cacheFluxo.set(url, p)
  return p
}

const BASE = '/backend/v1/casafruti/grupos-arvore'

const COLUNAS_DIA: ColunaGrid<DiaFluxo>[] = [
  {
    key: 'dia',
    titulo: 'Dia',
    largura: 70,
    min: 55,
    fixa: true,
    render: (d) => <span className="tabular-nums text-gray-900">{d.dia}</span>,
    valorOrdenacao: (d) => d.dia,
  },
  {
    key: 'semana',
    titulo: 'Sem',
    largura: 60,
    min: 50,
    render: (d) => <span className="text-gray-500 uppercase text-[9.5px]">{d.semana}</span>,
    valorOrdenacao: (d) => d.semana,
  },
  {
    key: 'receita_pg',
    titulo: 'Recebido',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-emerald-700">{brl(d.receita_pg)}</span>,
    valorOrdenacao: (d) => d.receita_pg || 0,
  },
  {
    key: 'merc_pg',
    titulo: 'Merc. pago',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.merc_pg)}</span>,
    valorOrdenacao: (d) => d.merc_pg || 0,
  },
  {
    key: 'desp_pg',
    titulo: 'Desp. paga',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.desp_pg)}</span>,
    valorOrdenacao: (d) => d.desp_pg || 0,
  },
  {
    key: 'geral_pg',
    titulo: 'Total pago',
    largura: 120,
    min: 90,
    alinhamento: 'right',
    render: (d) => (
      <span className="tabular-nums font-semibold text-red-700">{brl(d.geral_pg)}</span>
    ),
    valorOrdenacao: (d) => d.geral_pg || 0,
  },
  {
    key: 'saldo',
    titulo: 'Saldo do dia',
    largura: 125,
    min: 95,
    alinhamento: 'right',
    render: (d) => (
      <span
        className="tabular-nums font-bold inline-flex items-center gap-0.5 justify-end w-full"
        style={{ color: (d.saldo || 0) < 0 ? '#b91c1c' : '#047857' }}
      >
        {(d.saldo || 0) < 0 ? (
          <ArrowDownRight className="h-3 w-3" />
        ) : (
          <ArrowUpRight className="h-3 w-3" />
        )}
        {brl(d.saldo)}
      </span>
    ),
    valorOrdenacao: (d) => d.saldo || 0,
  },
  {
    key: 'receita_pd',
    titulo: 'Receita a receber',
    largura: 140,
    min: 105,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.receita_pd)}</span>,
    valorOrdenacao: (d) => d.receita_pd || 0,
  },
  {
    key: 'geral_pd',
    titulo: 'Total a pagar',
    largura: 130,
    min: 100,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.geral_pd)}</span>,
    valorOrdenacao: (d) => d.geral_pd || 0,
  },
  {
    key: 'efvcasa_tot',
    titulo: 'EFVCASA',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.efvcasa_tot)}</span>,
    valorOrdenacao: (d) => d.efvcasa_tot || 0,
  },
  /**
   * COLUNAS COMPLETAS DO LAYOUT SANKHYA — 01/12/2026 (item 5c)
   * ===========================================================
   * O dono: "o SQL fornecido para fluxo de caixa não foi utilizado para exibir
   * conforme layout do Sankhya enviado como referência".
   *
   * O BACKEND já devolvia os 23 campos de cada dia, fiel ao SQL:
   *   RECEITA_GERAL_* (tot/pg/ajustes/pd), MERC_*, EFVCASA_*, DESP_*,
   *   GERAL_* e o SALDO.
   *
   * O FRONT exibia só 10. Faltavam justamente as colunas que o ERP mostra e
   * que respondem "quanto está em aberto" — Geral/Merc/EF/Desp em
   * Total · Ajuste · Aberto.
   *
   * As colunas abaixo completam o layout. Ficam DEPOIS das de movimento para
   * não empurrar Recebido/Pago para a direita, e todas são ocultáveis pelo
   * botão "Colunas".
   */
  {
    key: 'data_venc',
    titulo: 'Dt. Venc',
    largura: 105,
    min: 85,
    alinhamento: 'center',
    render: (d) => <span className="tabular-nums text-gray-600">{d.data || '—'}</span>,
    valorOrdenacao: (d) => d.data || '',
  },
  {
    key: 'geral_tot',
    titulo: 'Geral Total',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.geral_tot)}</span>,
    valorOrdenacao: (d) => d.geral_tot || 0,
  },
  {
    key: 'geral_ajustes',
    titulo: 'Geral Ajuste',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.geral_ajustes)}</span>,
    valorOrdenacao: (d) => d.geral_ajustes || 0,
  },
  {
    key: 'merc_tot',
    titulo: 'Merc. Total',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.merc_tot)}</span>,
    valorOrdenacao: (d) => d.merc_tot || 0,
  },
  {
    key: 'merc_ajustes',
    titulo: 'Merc. Ajuste',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.merc_ajustes)}</span>,
    valorOrdenacao: (d) => d.merc_ajustes || 0,
  },
  {
    key: 'merc_pd',
    titulo: 'Merc. Aberto',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.merc_pd)}</span>,
    valorOrdenacao: (d) => d.merc_pd || 0,
  },
  {
    key: 'efvcasa_pg',
    titulo: 'EF Pago',
    largura: 118,
    min: 88,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.efvcasa_pg)}</span>,
    valorOrdenacao: (d) => d.efvcasa_pg || 0,
  },
  {
    key: 'efvcasa_ajustes',
    titulo: 'EF Ajuste',
    largura: 118,
    min: 88,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.efvcasa_ajustes)}</span>,
    valorOrdenacao: (d) => d.efvcasa_ajustes || 0,
  },
  {
    key: 'desp_tot',
    titulo: 'Desp. Total',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.desp_tot)}</span>,
    valorOrdenacao: (d) => d.desp_tot || 0,
  },
  {
    key: 'desp_ajustes',
    titulo: 'Desp. Ajuste',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.desp_ajustes)}</span>,
    valorOrdenacao: (d) => d.desp_ajustes || 0,
  },
  {
    key: 'desp_pd',
    titulo: 'Desp. Aberto',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.desp_pd)}</span>,
    valorOrdenacao: (d) => d.desp_pd || 0,
  },
  {
    key: 'receita_ajustes',
    titulo: 'Receita Ajuste',
    largura: 132,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.receita_ajustes)}</span>,
    valorOrdenacao: (d) => d.receita_ajustes || 0,
  },
]

export function CardFluxoCaixa({ ano, mes }: { ano: number; mes: number }) {
  const [card, setCard] = useState<any>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarFluxo(`${BASE}?fluxo=card&ano=${ano}&mes=${mes}`)
      .then((d: any) => {
        if (!vivo) return
        setCard(d?.card || null)
      })
      .catch((e: any) => {
        if (!vivo) return
        const m = String(e?.message || e)
        setErro(
          /abort|timeout/i.test(m) ? 'Consulta demorou. Tente novamente.' : 'Falha ao carregar',
        )
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const cor = '#0369a1'
  const saldo = card?.mes?.saldo ?? null

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        disabled={carregando}
        className="w-full text-left bg-white rounded-xl border p-2.5 h-full min-h-[128px] flex flex-col hover:shadow-md transition-shadow disabled:opacity-60"
        style={{ borderColor: '#e5e7eb' }}
      >
        <div className="flex items-start gap-1.5 min-w-0">
          <span
            className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
            style={{ background: cor + '18', color: cor }}
          >
            <Wallet className="h-3 w-3" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-gray-900 leading-tight">Fluxo de Caixa</div>
            <div className="text-[8.5px] text-gray-500 leading-tight">TGFFIN · recebido − pago</div>
          </div>
        </div>

        {carregando ? (
          <div className="flex-1 flex items-center mt-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
          </div>
        ) : erro ? (
          <div className="flex-1 flex items-center mt-1">
            <div className="text-[9px] text-red-600 leading-tight">{erro}</div>
          </div>
        ) : (
          <div className="flex-1 flex items-center mt-1">
            <div
              className="text-[13px] font-bold tabular-nums leading-tight"
              style={{ color: (saldo || 0) < 0 ? '#b91c1c' : '#047857' }}
            >
              {brlMil(saldo)}
            </div>
          </div>
        )}

        <div
          className="mt-1 pt-1 border-t grid grid-cols-2 gap-x-1.5 text-[8.5px] leading-tight"
          style={{ borderColor: '#f3f4f6' }}
        >
          <div className="text-left min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              M.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {brlMil(card?.ma?.saldo)}
            </div>
            {/*
              VARIAÇÃO COM BASE NEGATIVA — opção B (01/12/2026)
              ==================================================
              Percentual sobre base negativa inverte o sinal e mente. Medido:
                M.A -2.347.632,80 → mês 94.065,76 dava "-104%", parecendo
                queda, quando o saldo MELHOROU R$ 2,4 Mi.
              Quando a base é negativa, mostramos a DIFERENÇA EM R$; o
              percentual só aparece com base positiva.
            */}
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{
                color:
                  (card?.base_ma_negativa ? (card?.dif_ma ?? 0) : (card?.var_ma ?? 0)) >= 0
                    ? '#047857'
                    : '#b91c1c',
              }}
            >
              {card?.base_ma_negativa
                ? card?.dif_ma === null || card?.dif_ma === undefined
                  ? '—'
                  : (card.dif_ma >= 0 ? '+' : '') + brlMil(card.dif_ma)
                : pctTxt(card?.var_ma)}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              A.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {brlMil(card?.aa?.saldo)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{
                color:
                  (card?.base_aa_negativa ? (card?.dif_aa ?? 0) : (card?.var_aa ?? 0)) >= 0
                    ? '#047857'
                    : '#b91c1c',
              }}
            >
              {card?.base_aa_negativa
                ? card?.dif_aa === null || card?.dif_aa === undefined
                  ? '—'
                  : (card.dif_aa >= 0 ? '+' : '') + brlMil(card.dif_aa)
                : pctTxt(card?.var_aa)}
            </div>
          </div>
        </div>
      </button>

      {aberto && <DetalheFluxo ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

function DetalheFluxo({ ano, mes, onFechar }: { ano: number; mes: number; onFechar: () => void }) {
  const [dias, setDias] = useState<DiaFluxo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [maximizado, setMaximizado] = useState(false)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarFluxo(`${BASE}?fluxo=dia&ano=${ano}&mes=${mes}`)
      .then((d: any) => {
        if (!vivo) return
        setDias(d?.dias || [])
      })
      .catch((e: any) => {
        if (vivo) setErro(String(e?.message || e).slice(0, 120))
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const soma = (campo: keyof DiaFluxo) => dias.reduce((a, d) => a + (Number(d[campo]) || 0), 0)

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-2">
      <div
        className={cn(
          'bg-white rounded-xl shadow-2xl flex flex-col overflow-hidden',
          // ITEM 0c/0d (30/11/2026): tela cheia no drilldown.
          'w-[98vw] h-[95vh]',
        )}
      >
        <div
          className="flex items-center gap-2 px-3 py-2 border-b shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <Wallet className="h-4 w-4" style={{ color: '#0369a1' }} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold text-gray-900 leading-tight">
              Fluxo de Caixa
            </div>
            <div className="text-[9.5px] text-gray-500 leading-tight">
              TGFFIN por vencimento · receita × mercadoria × despesa
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMaximizado((v) => !v)}
            className="px-2 py-1 rounded border text-[10px] text-gray-600 hover:bg-gray-50"
            style={{ borderColor: '#e5e7eb' }}
          >
            {maximizado ? 'Restaurar' : 'Maximizar'}
          </button>
          <button
            type="button"
            onClick={onFechar}
            className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
            title="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-2">
          {carregando ? (
            <div className="p-4">
              {/* ITEM 13b (29/11/2026): barra de progresso ao carregar a tela */}
              <BarraProgresso
                ativo={carregando}
                rotulo="Carregando o movimento do dia a dia"
                estimativaMs={40000}
              />
            </div>
          ) : erro ? (
            <div className="p-4 text-[11px] text-red-600">{erro}</div>
          ) : (
            <GridConfiguravel
              generico={null as unknown as DiaFluxo}
              id="casafruti-fluxo-dia"
              colunas={COLUNAS_DIA}
              linhas={dias}
              alturaMax={560}
              chaveLinha={(d, i) => d.data + '-' + i}
              vazio="Nenhum lançamento no período."
              rodapePorColuna={{
                dia: `TOTAL (${dias.length})`,
                semana: '',
                data_venc: '',
                receita_pg: brl(soma('receita_pg')),
                merc_pg: brl(soma('merc_pg')),
                desp_pg: brl(soma('desp_pg')),
                geral_pg: brl(soma('geral_pg')),
                saldo: brl(soma('saldo')),
                receita_pd: brl(soma('receita_pd')),
                geral_pd: brl(soma('geral_pd')),
                efvcasa_tot: brl(soma('efvcasa_tot')),
                // colunas completas do layout Sankhya (item 5c)
                geral_tot: brl(soma('geral_tot')),
                geral_ajustes: brl(soma('geral_ajustes')),
                merc_tot: brl(soma('merc_tot')),
                merc_ajustes: brl(soma('merc_ajustes')),
                merc_pd: brl(soma('merc_pd')),
                efvcasa_pg: brl(soma('efvcasa_pg')),
                efvcasa_ajustes: brl(soma('efvcasa_ajustes')),
                desp_tot: brl(soma('desp_tot')),
                desp_ajustes: brl(soma('desp_ajustes')),
                desp_pd: brl(soma('desp_pd')),
                receita_ajustes: brl(soma('receita_ajustes')),
              }}
            />
          )}
        </div>

        <div
          className="px-3 py-1.5 border-t text-[9px] text-gray-400 shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          Fonte: TGFFIN (RECDESP -1/1, sem provisão, VLRDESDOB &gt; 0) · por DTVENC · mercadoria =
          naturezas 1020401/1020402/1051604/2010101/3010101/3010104
        </div>
      </div>
    </div>
  )
}
