import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Loader2, TrendingUp, X, ArrowLeft } from 'lucide-react'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { cn } from '@/lib/utils'

/**
 * CARD INVESTIMENTOS — item 13 (30/11/2026)
 * =========================================
 *
 * PEDIDO: "Criar card Investimentos a partir da estrutura e código do card
 * despesas considerando somente documentos que tenham o grupo de natureza pai
 * 3.00.00.00 e seus subgrupos"
 *
 * POR QUE ELE É NECESSÁRIO
 * O card Despesas usa o critério do ERP (`RECDESP = -1`) e por isso inclui
 * INVESTIMENTO EM ESTOQUE — que é compra de ativo, não despesa. Separar aqui
 * evita ter de escolher entre "bater com o ERP" e "não misturar estoque com
 * despesa": os dois cards convivem, cada um com sua régua.
 *
 * ESCOPO NO BACKEND
 * `?investimentos=...` filtra as naturezas sob CODNAT 3000000 (3.00.00) em
 * até 3 níveis de descida via TGFNAT.CODNATPAI.
 *
 * NÍVEIS: loja → grupo de natureza → natureza → documentos
 */

interface LinhaInv {
  codemp?: number
  loja?: string
  nome?: string
  codnat?: number
  mes: number
  notas?: number
  perc?: number | null
}

interface DocInv {
  data: string
  codparc: number | null
  parceiro: string
  numnota: number | null
  valor: number
  natureza: string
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

const num = (v?: number | null, d = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })

const pct = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

const cache = new Map<string, Promise<any>>()
function buscar(url: string): Promise<any> {
  const g = cache.get(url)
  if (g) return g
  const base = (pb as any).baseURL || ''
  const token = pb.authStore?.token || ''
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 150000)
  const p = fetch(base + url, {
    method: 'GET',
    signal: ctrl.signal,
    headers: token ? { Authorization: token } : undefined,
  })
    .then((r) => {
      clearTimeout(t)
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    })
    .catch((e) => {
      clearTimeout(t)
      cache.delete(url)
      throw e
    })
  cache.set(url, p)
  return p
}

const BASE = '/backend/v1/casafruti/grupos-arvore'
const COR = '#7c3aed'

export function CardInvestimentos({ ano, mes }: { ano: number; mes: number }) {
  const [card, setCard] = useState<any>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscar(`${BASE}?investimentos=card&ano=${ano}&mes=${mes}`)
      .then((d) => {
        if (vivo) setCard(d?.card || null)
      })
      .catch((e) => {
        if (!vivo) return
        const m = String(e?.message || e)
        setErro(/abort|timeout/i.test(m) ? 'Consulta demorou' : 'Falha ao carregar')
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const total = card?.mes ?? null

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
            style={{ background: COR + '18', color: COR }}
          >
            <TrendingUp className="h-3 w-3" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-gray-900 leading-tight">Investimentos</div>
            <div className="text-[8.5px] text-gray-500 leading-tight">
              naturezas sob 3.00.00 · TGFFIN
            </div>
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
              style={{ color: COR }}
            >
              {brlMil(total)}
            </div>
          </div>
        )}

        <div
          className="mt-1 pt-1 border-t text-[8.5px] leading-tight"
          style={{ borderColor: '#f3f4f6' }}
        >
          <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
            NFs no mês
          </div>
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {card?.total_notas ? num(card.total_notas) : '—'}
          </div>
        </div>
      </button>

      {aberto && <DetalheInvestimentos ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

function DetalheInvestimentos({
  ano,
  mes,
  onFechar,
}: {
  ano: number
  mes: number
  onFechar: () => void
}) {
  const [nivel, setNivel] = useState(1)
  const [loja, setLoja] = useState<LinhaInv | null>(null)
  const [grupo, setGrupo] = useState<LinhaInv | null>(null)
  const [natureza, setNatureza] = useState<LinhaInv | null>(null)
  const [dados, setDados] = useState<any>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [maximizado, setMaximizado] = useState(false)

  const modo = nivel === 1 ? 'card' : nivel === 2 ? 'n2' : nivel === 3 ? 'n3' : 'n4'
  const qs =
    `${BASE}?investimentos=${modo}&ano=${ano}&mes=${mes}` +
    (loja ? `&empresa=${loja.codemp}` : '') +
    (grupo ? `&grupo=${grupo.codnat}` : '') +
    (natureza ? `&nat=${natureza.codnat}` : '')

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscar(qs)
      .then((d) => {
        if (vivo) setDados(d)
      })
      .catch((e) => {
        if (vivo) setErro(String(e?.message || e).slice(0, 120))
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [qs])

  const abrirLoja = (l: LinhaInv) => {
    setLoja(l)
    setGrupo(null)
    setNatureza(null)
    setNivel(2)
  }
  const abrirGrupo = (g: LinhaInv) => {
    setGrupo(g)
    setNatureza(null)
    setNivel(3)
  }
  const abrirNatureza = (n: LinhaInv) => {
    setNatureza(n)
    setNivel(4)
  }
  const voltar = () => {
    if (nivel === 4) {
      setNatureza(null)
      setNivel(3)
    } else if (nivel === 3) {
      setGrupo(null)
      setNivel(2)
    } else if (nivel === 2) {
      setLoja(null)
      setNivel(1)
    }
  }

  const titulo =
    nivel === 1
      ? 'Investimentos · Lojas'
      : nivel === 2
        ? `Grupos de natureza · ${loja?.loja || ''}`
        : nivel === 3
          ? `Naturezas · ${grupo?.nome || ''}`
          : `Documentos · ${natureza?.nome || ''}`

  const colunasN: ColunaGrid<LinhaInv>[] = [
    {
      key: 'nome',
      titulo: nivel === 1 ? 'Nome da loja' : nivel === 2 ? 'Grupo de natureza' : 'Natureza',
      largura: 300,
      min: 140,
      fixa: true,
      render: (l) => (
        <span className="text-gray-900 truncate block">{l.loja || l.nome || '—'}</span>
      ),
      valorOrdenacao: (l) => l.loja || l.nome || '',
    },
    {
      key: 'notas',
      titulo: 'Qtd NFs',
      largura: 95,
      min: 70,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-gray-500">{num(l.notas)}</span>,
      valorOrdenacao: (l) => l.notas || 0,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 135,
      min: 95,
      alinhamento: 'right',
      render: (l) => (
        <span className="tabular-nums font-semibold" style={{ color: COR }}>
          {brl(l.mes)}
        </span>
      ),
      valorOrdenacao: (l) => l.mes || 0,
    },
  ]

  if (nivel === 2 || nivel === 3) {
    colunasN.splice(1, 0, {
      key: 'codemp',
      titulo: nivel === 2 ? 'Cód loja' : 'Cód natureza',
      largura: 95,
      min: 70,
      alinhamento: 'right',
      render: (l) => (
        <span className="tabular-nums text-gray-500">{l.codemp ?? l.codnat ?? '—'}</span>
      ),
      valorOrdenacao: (l) => l.codemp || l.codnat || 0,
    })
  }

  const colunasDoc: ColunaGrid<DocInv>[] = [
    {
      key: 'data',
      titulo: 'Data',
      largura: 95,
      min: 75,
      fixa: true,
      render: (d) => <span className="tabular-nums text-gray-700">{d.data}</span>,
      valorOrdenacao: (d) => d.data,
    },
    {
      key: 'numnota',
      titulo: 'NF',
      largura: 80,
      min: 60,
      alinhamento: 'right',
      render: (d) => <span className="tabular-nums text-gray-600">{d.numnota ?? '—'}</span>,
      valorOrdenacao: (d) => d.numnota || 0,
    },
    {
      key: 'parceiro',
      titulo: 'Parceiro',
      largura: 240,
      min: 120,
      render: (d) => (
        <span className="text-gray-700 truncate block" title={d.parceiro}>
          {d.parceiro || '—'}
        </span>
      ),
      valorOrdenacao: (d) => d.parceiro || '',
    },
    {
      key: 'natureza',
      titulo: 'Natureza',
      largura: 220,
      min: 110,
      render: (d) => (
        <span className="text-gray-500 truncate block" title={d.natureza}>
          {d.natureza}
        </span>
      ),
      valorOrdenacao: (d) => d.natureza || '',
    },
    {
      key: 'valor',
      titulo: 'R$ Valor',
      largura: 130,
      min: 95,
      alinhamento: 'right',
      render: (d) => (
        <span className="tabular-nums font-semibold" style={{ color: COR }}>
          {brl(d.valor)}
        </span>
      ),
      valorOrdenacao: (d) => d.valor || 0,
    },
  ]

  const lista: LinhaInv[] =
    nivel === 1
      ? dados?.n1 || []
      : nivel === 2
        ? dados?.n2 || []
        : nivel === 3
          ? dados?.n3 || []
          : []
  const docs: DocInv[] = nivel === 4 ? dados?.n4 || [] : []

  const somaMes = lista.reduce((a, x) => a + (x.mes || 0), 0)
  const somaNf = lista.reduce((a, x) => a + (x.notas || 0), 0)
  const somaDoc = docs.reduce((a, x) => a + (x.valor || 0), 0)

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-2">
      <div
        className={cn(
          'bg-white rounded-xl shadow-2xl flex flex-col overflow-hidden',
          // ITEM 0c/0d (30/11/2026): drilldown abre em TELA CHEIA.
          // O dono relatou que a tela anterior ficava aberta por baixo e
          // parecia estar processando junto.
          'w-[98vw] h-[95vh]',
        )}
      >
        <div
          className="flex items-center gap-2 px-3 py-2 border-b shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          {nivel > 1 && (
            <button
              type="button"
              onClick={voltar}
              className="inline-flex items-center gap-1 text-[10.5px] text-gray-600 hover:text-gray-900 px-2 py-1 rounded border"
              style={{ borderColor: '#e5e7eb' }}
            >
              <ArrowLeft className="h-3 w-3" />
              Voltar
            </button>
          )}
          <TrendingUp className="h-4 w-4 shrink-0" style={{ color: COR }} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold text-gray-900 leading-tight">Investimentos</div>
            <div className="text-[9.5px] text-gray-500 leading-tight truncate">{titulo}</div>
          </div>
          <div className="text-right mr-2 shrink-0">
            <div className="text-[8.5px] text-gray-400 uppercase leading-none">Total do nível</div>
            <div className="text-[12px] font-bold tabular-nums" style={{ color: COR }}>
              {brlMil(nivel === 4 ? somaDoc : somaMes)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMaximizado((v) => !v)}
            className="px-2 py-1 rounded border text-[10px] text-gray-600 hover:bg-gray-50 shrink-0"
            style={{ borderColor: '#e5e7eb' }}
          >
            {maximizado ? 'Restaurar' : 'Maximizar'}
          </button>
          <button
            type="button"
            onClick={onFechar}
            className="p-1.5 rounded hover:bg-gray-100 text-gray-500 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-2">
          {carregando ? (
            <div className="p-4">
              <BarraProgresso
                ativo={carregando}
                rotulo={titulo}
                estimativaMs={25000}
                etapasConcluidas={nivel - 1}
                etapasTotal={4}
              />
            </div>
          ) : erro ? (
            <div className="p-4 text-[11px] text-red-600">{erro}</div>
          ) : nivel === 4 ? (
            <GridConfiguravel
              generico={null as unknown as DocInv}
              id="casafruti-inv-docs"
              colunas={colunasDoc}
              linhas={docs}
              alturaMax={520}
              chaveLinha={(d, i) => d.data + '-' + i}
              vazio="Nenhum documento nesta natureza."
              onDoubleClickLinha={undefined}
              rodapePorColuna={{
                data: `TOTAL (${docs.length})`,
                numnota: '',
                parceiro: '',
                natureza: '',
                valor: brl(somaDoc),
              }}
            />
          ) : (
            <>
              <GridConfiguravel
                generico={null as unknown as LinhaInv}
                id={'casafruti-inv-niv' + nivel}
                colunas={colunasN}
                linhas={lista}
                alturaMax={520}
                chaveLinha={(l, i) => String(l.codemp || l.codnat || i)}
                vazio="Nenhum lançamento neste nível."
                onDoubleClickLinha={(l) => {
                  if (nivel === 1) abrirLoja(l)
                  else if (nivel === 2) abrirGrupo(l)
                  else abrirNatureza(l)
                }}
                rodapePorColuna={{
                  codemp: '',
                  nome: `TOTAL (${lista.length})`,
                  notas: num(somaNf),
                  mes: brl(somaMes),
                }}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique numa linha para abrir o próximo nível.
              </div>
            </>
          )}
        </div>

        <div
          className="px-3 py-1.5 border-t text-[9px] text-gray-400 shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          Fonte: TGFFIN por DTVENC · RECDESP -1 · sem provisão · naturezas sob 3.00.00
          (TGFNAT.CODNATPAI)
        </div>
      </div>
    </div>
  )
}
