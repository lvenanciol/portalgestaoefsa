import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, X, ChevronRight, Loader2 } from 'lucide-react'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { cn } from '@/lib/utils'
import pb from '@/lib/pocketbase/client'

/**
 * DETALHE DE GRUPOS — LAYOUT N1 / N2 / N3 (02/12/2026)
 * =====================================================
 *
 * Substitui o `DetalheGrupo` antigo pela camada visual dos três níveis:
 *
 *   N1 · Grupos      → R$ Mês · R$ A.A · % Var A.A · R$ M.A · % Var M.A
 *   N2 · Subgrupos   → + Participação · + Δ Visual · + qtd de subgrupos
 *   N3 · Produtos    → grade completa com Qtd, Custo méd., Venda méd.,
 *                      % Part., R$ CMV, % CMV (escala de calor)
 *
 * CONSULTA PRESERVADA
 * -------------------
 * Usa exatamente as rotas que já existiam:
 *   /backend/v1/casafruti/grupos-arvore?ano&mes&nivel=pai&tipo=
 *   /backend/v1/casafruti/grupos-arvore?ano&mes&nivel=filho&pai=&tipo=
 * Nenhuma query nova, nenhum TOP novo, nenhuma regra de valor nova.
 *
 * O que mudou é só a camada visual — mais os rótulos de escopo, que o dono
 * apontou como errados no nível 2 ("240 produtos" numa tela de subgrupos).
 */

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const num = (v?: number | null, d = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (v?: number | null, d = 1) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`
const sinal = (v?: number | null) => (v === null || v === undefined ? '—' : v > 0 ? '+' : '')

/* ---------------------------------------------------------------- VISUAIS */

/** variação sempre com cor + seta + sinal (WCAG 1.4.1) */
function VarChip({ v, compacto }: { v?: number | null; compacto?: boolean }) {
  if (v === null || v === undefined || v === 0) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-md font-semibold',
          compacto ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
        )}
        style={{ color: '#92400E', background: '#FFFBEB' }}
      >
        {pct(v)}
      </span>
    )
  }
  const pos = v > 0
  const cor = pos ? '#15803D' : '#B91C1C'
  const bg = pos ? '#ECFDF5' : '#FEF2F2'
  const Seta = pos ? ArrowUp : ArrowDown
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-semibold tabular-nums',
        compacto ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
      )}
      style={{ color: cor, background: bg }}
    >
      <Seta className="w-2.5 h-2.5" strokeWidth={3} aria-hidden="true" />
      {sinal(v)}
      {pct(v)}
    </span>
  )
}

/** escala de calor do % CMV — o número está sempre impresso, a cor é reforço */
function CmvCelula({ valor }: { valor?: number | null }) {
  if (valor === null || valor === undefined) return <span>{'—'}</span>
  const bg = valor < 50 ? '#ECFDF5' : valor <= 60 ? '#FFFBEB' : '#FEF2F2'
  return (
    <span
      className="inline-block px-1.5 py-0.5 rounded-md font-semibold tabular-nums text-[11px]"
      style={{ background: bg, color: '#0F172A' }}
    >
      {pct(valor, 2)}
    </span>
  )
}

/** micro-barra de participação */
function MicroBarra({ pctValor, maximo }: { pctValor: number; maximo: number }) {
  const w = maximo ? (pctValor / maximo) * 100 : 0
  return (
    <span className="inline-flex items-center gap-2 justify-end">
      <span
        className="inline-block h-[5px] w-11 rounded-full overflow-hidden shrink-0"
        style={{ background: '#E8EDEB' }}
        aria-hidden="true"
      >
        <span
          className="block h-full rounded-full"
          style={{ width: Math.max(2, w) + '%', background: '#1F7A4D' }}
        />
      </span>
      <span className="tabular-nums text-[11px] font-semibold min-w-[48px] text-right">
        {pct(pctValor, 2)}
      </span>
    </span>
  )
}

/** Δ visual — barra divergente a partir do centro */
function DeltaVisual({ v }: { v?: number | null }) {
  const valor = v || 0
  const max = 30
  const w = Math.min(50, (Math.abs(valor) / max) * 50)
  const cor = valor > 0 ? '#15803D' : valor < 0 ? '#B91C1C' : '#C4CDC9'
  return (
    <span className="inline-flex justify-center w-full" aria-hidden="true">
      <span
        className="relative block h-[14px] w-[84px] rounded overflow-hidden"
        style={{ background: '#F1F4F3' }}
      >
        <span
          className="absolute top-[2px] bottom-[2px]"
          style={{
            background: cor,
            borderRadius: 3,
            ...(valor >= 0
              ? { left: '50%', width: (valor === 0 ? 1 : w) + '%' }
              : { right: '50%', width: w + '%' }),
          }}
        />
        <span className="absolute top-0 bottom-0 left-1/2 w-px" style={{ background: '#D7DEDB' }} />
      </span>
    </span>
  )
}

/* ---------------------------------------------------------------- TIPOS */

type Nivel = 1 | 2 | 3

interface LinhaGrupo {
  codgrupo: number
  grupo: string
  faturamento_mes: number
  faturamento_aa: number
  faturamento_ma: number
  var_aa: number | null
  var_ma: number | null
  cmv_mes: number | null
  cmv_aa: number | null
  cmv_ma: number | null
  cupons_mes: number
  ticket_mes: number | null
  preco_mes: number | null
  qtd_mes?: number
  qtdSubgrupos?: number
  [k: string]: any
}

const TTL = 6 * 60 * 60 * 1000

async function buscar(url: string): Promise<any> {
  const chave = 'casafruti_novo:' + url
  try {
    const bruto = window.localStorage.getItem(chave)
    if (bruto) {
      const obj = JSON.parse(bruto)
      if (obj && Date.now() - obj.em < TTL) return obj.dados
    }
  } catch (_) {
    /* cache é otimização, nunca bloqueio */
  }
  const r = await pb.send(url, { method: 'GET' })
  try {
    window.localStorage.setItem(chave, JSON.stringify({ em: Date.now(), dados: r }))
  } catch (_) {
    /* quota */
  }
  return r
}

/* ---------------------------------------------------------------- DERIVAÇÃO DE PRODUTO */

/**
 * O backend `grupo-produtos` pode não devolver `custo_medio_mes`,
 * `venda_media_mes` nem `cmv_reais_mes`. O componente antigo derivava:
 *
 *   vendaMedia = faturamento ÷ quantidade  (é o `preco_mes` do ERP)
 *   custoMedio = vendaMedia × (% CMV ÷ 100)
 *   R$ CMV     = custoMedio × quantidade
 *
 * Repito a mesma regra aqui, sem inventar número: se faltar a base, devolve
 * null e a célula mostra "—".
 */
function vendaMediaDe(p: any): number | null {
  if (p.venda_media_mes !== undefined && p.venda_media_mes !== null) return p.venda_media_mes
  if (p.preco_mes !== undefined && p.preco_mes !== null) return p.preco_mes
  const fat = Number(p.faturamento_mes) || 0
  const q = Number(p.qtd_mes) || 0
  return fat && q ? fat / q : null
}

function custoMedioDe(p: any): number | null {
  if (p.custo_medio_mes !== undefined && p.custo_medio_mes !== null) return p.custo_medio_mes
  const vm = vendaMediaDe(p)
  const cmv = p.cmv_mes
  if (vm === null || cmv === null || cmv === undefined) return null
  return vm * (Number(cmv) / 100)
}

function cmvReaisDe(p: any): number | null {
  if (p.cmv_reais_mes !== undefined && p.cmv_reais_mes !== null) return p.cmv_reais_mes
  const cm = custoMedioDe(p)
  const q = Number(p.qtd_mes) || 0
  if (cm !== null && q) return cm * q
  const pctCmv = p.cmv_mes
  const fat = Number(p.faturamento_mes) || 0
  if (pctCmv !== null && pctCmv !== undefined && fat) return (Number(pctCmv) / 100) * fat
  return null
}

function cmvPctDe(p: any): number | null {
  if (p.cmv_pct !== undefined && p.cmv_pct !== null) return p.cmv_pct
  if (p.cmv_mes !== undefined && p.cmv_mes !== null) return p.cmv_mes
  const fat = Number(p.faturamento_mes) || 0
  const cmv = cmvReaisDe(p)
  return fat && cmv !== null ? (cmv / fat) * 100 : null
}

/* ---------------------------------------------------------------- COMPONENTE */

export function DetalheGruposNovo({
  tipo,
  tituloCard,
  periodo,
  comparativos,
  ano,
  mes,
  onFechar,
}: {
  tipo: string
  tituloCard: string
  periodo: string
  comparativos?: { aa?: string; ma?: string }
  ano: number
  mes: number
  onFechar: () => void
}) {
  const [nivel, setNivel] = useState<Nivel>(1)
  const [pai, setPai] = useState<LinhaGrupo | null>(null)
  const [filho, setFilho] = useState<LinhaGrupo | null>(null)

  const [pais, setPais] = useState<LinhaGrupo[] | null>(null)
  const [filhos, setFilhos] = useState<LinhaGrupo[] | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [segundos, setSegundos] = useState(0)

  // cronômetro
  useEffect(() => {
    if (!carregando) {
      setSegundos(0)
      return
    }
    const t0 = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - t0) / 1000)), 250)
    return () => clearInterval(t)
  }, [carregando])

  /* nível 1 — grupos pai */
  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscar(`/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=pai&tipo=${tipo}`)
      .then((r) => {
        if (!vivo) return
        setPais((r?.grupos || []) as LinhaGrupo[])
      })
      .catch((e) => vivo && setErro(e?.message || String(e)))
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
  }, [ano, mes, tipo])

  /* nível 2 — subgrupos do pai */
  const abrirPai = async (g: LinhaGrupo) => {
    setPai(g)
    setNivel(2)
    setFilhos(null)
    setCarregando(true)
    setErro('')
    try {
      const r = await buscar(
        `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=filho&pai=${g.codgrupo}&tipo=${tipo}`,
      )
      setFilhos((r?.grupos || []) as LinhaGrupo[])
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }

  /* nível 3 — produtos do subgrupo */
  const abrirFilho = async (g: LinhaGrupo) => {
    setFilho(g)
    setNivel(3)
    setProdutos(null)
    setCarregando(true)
    setErro('')
    try {
      /**
       * ROTA DE PRODUTOS — 02/12/2026
       *
       * Produtos NÃO vivem em `grupos-arvore`: é a rota `grupo-produtos`, que
       * já existia e alimenta este nível há várias rodadas.
       *
       * Eu usei a rota errada e a tela mostrou "Something went wrong." — o
       * `grupos-arvore` não aceita `nivel=produtos`.
       */
      const r = await buscar(
        `/backend/v1/casafruti/grupo-produtos?ano=${ano}&mes=${mes}&grupo=${g.codgrupo}&tipo=${tipo}`,
      )
      setProdutos((r?.produtos || []) as any[])
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }

  const voltar = () => {
    if (nivel === 3) {
      setFilho(null)
      setNivel(2)
    } else if (nivel === 2) {
      setPai(null)
      setNivel(1)
    } else onFechar()
  }

  const lista = nivel === 1 ? pais || [] : nivel === 2 ? filhos || [] : produtos || []

  /* ---------------- totais calculados da lista, nunca digitados ---------------- */
  const totais = useMemo(() => {
    if (nivel === 3) {
      const arr = (produtos || []) as any[]
      const m = arr.reduce((a, p) => a + (Number(p.faturamento_mes) || 0), 0)
      const c = arr.reduce((a, p) => a + (cmvReaisDe(p) || 0), 0)
      const q = arr.reduce((a, p) => a + (Number(p.qtd_mes) || 0), 0)
      const aa = arr.reduce((a, p) => a + (Number(p.faturamento_aa) || 0), 0)
      const ma = arr.reduce((a, p) => a + (Number(p.faturamento_ma) || 0), 0)
      /* CMV médio = soma(R$ CMV) ÷ soma(R$ Mês) — nunca média dos percentuais */
      return {
        mes: m,
        cmv: c,
        qtd: q,
        aa,
        ma,
        varAA: aa ? ((m - aa) / aa) * 100 : null,
        varMA: ma ? ((m - ma) / ma) * 100 : null,
        cmvPct: m ? (c / m) * 100 : null,
      }
    }
    const arr = lista as LinhaGrupo[]
    const m = arr.reduce((a, g) => a + (Number(g.faturamento_mes) || 0), 0)
    const aa = arr.reduce((a, g) => a + (Number(g.faturamento_aa) || 0), 0)
    const ma = arr.reduce((a, g) => a + (Number(g.faturamento_ma) || 0), 0)
    return {
      mes: m,
      aa,
      ma,
      varAA: aa ? ((m - aa) / aa) * 100 : null,
      varMA: ma ? ((m - ma) / ma) * 100 : null,
    }
  }, [nivel, lista, produtos])

  const maxPart = useMemo(() => {
    const arr = lista as LinhaGrupo[]
    const m = totais.mes || 1
    return Math.max(1, ...arr.map((g) => ((Number(g.faturamento_mes) || 0) / m) * 100))
  }, [lista, totais.mes])

  /* ---------------- colunas nível 1 e 2 ---------------- */
  const colunasGrupo: ColunaGrid<LinhaGrupo>[] = [
    {
      key: 'grupo',
      titulo: nivel === 2 ? 'Subgrupo' : 'Grupo de produtos',
      largura: 260,
      min: 150,
      fixa: true,
      render: (g) => (
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{ background: '#1F7A4D' }}
            aria-hidden="true"
          />
          <span className="font-semibold text-gray-900 truncate text-[12px]">{g.grupo}</span>
        </span>
      ),
      valorOrdenacao: (g) => g.grupo,
    },
    {
      key: 'partic',
      titulo: 'Participação',
      largura: 150,
      min: 120,
      alinhamento: 'right',
      render: (g) => {
        const v = totais.mes ? ((Number(g.faturamento_mes) || 0) / totais.mes) * 100 : 0
        return <MicroBarra pctValor={v} maximo={maxPart} />
      },
      valorOrdenacao: (g) => g.faturamento_mes,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 130,
      min: 95,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums text-[12px] font-semibold text-gray-900">
          {brl(g.faturamento_mes)}
        </span>
      ),
      valorOrdenacao: (g) => g.faturamento_mes,
    },
    {
      key: 'aa',
      titulo: 'R$ A.A',
      largura: 128,
      min: 95,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(g.faturamento_aa)}</span>
      ),
      valorOrdenacao: (g) => g.faturamento_aa,
    },
    {
      key: 'vaa',
      titulo: '% Var A.A',
      largura: 105,
      min: 85,
      alinhamento: 'right',
      render: (g) => <VarChip v={g.var_aa} compacto />,
      valorOrdenacao: (g) => g.var_aa || 0,
    },
    {
      key: 'ma',
      titulo: 'R$ M.A',
      largura: 128,
      min: 95,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(g.faturamento_ma)}</span>
      ),
      valorOrdenacao: (g) => g.faturamento_ma,
    },
    {
      key: 'vma',
      titulo: '% Var M.A',
      largura: 105,
      min: 85,
      alinhamento: 'right',
      render: (g) => <VarChip v={g.var_ma} compacto />,
      valorOrdenacao: (g) => g.var_ma || 0,
    },
  ]

  if (nivel === 2) {
    colunasGrupo.push({
      key: 'delta',
      titulo: 'Δ Visual',
      largura: 100,
      min: 90,
      alinhamento: 'right',
      render: (g) => <DeltaVisual v={g.var_ma} />,
      valorOrdenacao: (g) => g.var_ma || 0,
    })
  }

  /* ---------------- colunas nível 3 — produtos ---------------- */
  const colunasProduto: ColunaGrid<any>[] = [
    {
      key: 'codprod',
      titulo: 'Código',
      largura: 80,
      min: 62,
      fixa: true,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[11px] text-gray-500 font-medium">{p.codprod}</span>
      ),
      valorOrdenacao: (p) => p.codprod,
    },
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 250,
      min: 140,
      render: (p) => (
        <span className="font-semibold text-gray-900 truncate block text-[12px]" title={p.produto}>
          {p.produto}
        </span>
      ),
      valorOrdenacao: (p) => p.produto,
    },
    {
      key: 'qtd',
      titulo: 'Qtd',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-[12px]">{num(p.qtd_mes, 2)}</span>,
      valorOrdenacao: (p) => p.qtd_mes || 0,
    },
    {
      key: 'custo_medio',
      titulo: 'Custo méd.',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(custoMedioDe(p))}</span>
      ),
      valorOrdenacao: (p) => custoMedioDe(p) || 0,
    },
    {
      key: 'venda_media',
      titulo: 'Venda méd.',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(vendaMediaDe(p))}</span>
      ),
      valorOrdenacao: (p) => vendaMediaDe(p) || 0,
    },
    {
      key: 'partic',
      titulo: '% Part.',
      largura: 120,
      min: 100,
      alinhamento: 'right',
      render: (p) => {
        const v = totais.mes ? ((Number(p.faturamento_mes) || 0) / totais.mes) * 100 : 0
        return <MicroBarra pctValor={v} maximo={maxPart} />
      },
      valorOrdenacao: (p) => p.faturamento_mes || 0,
    },
    {
      key: 'cmv_reais',
      titulo: 'R$ CMV',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(cmvReaisDe(p))}</span>
      ),
      valorOrdenacao: (p) => cmvReaisDe(p) || 0,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 120,
      min: 95,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] font-semibold text-gray-900">
          {brl(p.faturamento_mes)}
        </span>
      ),
      valorOrdenacao: (p) => p.faturamento_mes || 0,
    },
    {
      key: 'cmv_pct',
      titulo: '% CMV',
      largura: 85,
      min: 70,
      alinhamento: 'right',
      render: (p) => <CmvCelula valor={cmvPctDe(p)} />,
      valorOrdenacao: (p) => cmvPctDe(p) || 0,
    },
    {
      key: 'aa',
      titulo: 'R$ A.A',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(p.faturamento_aa)}</span>
      ),
      valorOrdenacao: (p) => p.faturamento_aa || 0,
    },
    {
      key: 'vaa',
      titulo: '% Var A.A',
      largura: 95,
      min: 80,
      alinhamento: 'right',
      render: (p) => <VarChip v={p.var_aa} compacto />,
      valorOrdenacao: (p) => p.var_aa || 0,
    },
    {
      key: 'ma',
      titulo: 'R$ M.A',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(p.faturamento_ma)}</span>
      ),
      valorOrdenacao: (p) => p.faturamento_ma || 0,
    },
    {
      key: 'vma',
      titulo: '% Var M.A',
      largura: 95,
      min: 80,
      alinhamento: 'right',
      render: (p) => <VarChip v={p.var_ma} compacto />,
      valorOrdenacao: (p) => p.var_ma || 0,
    },
  ]

  const rotuloNivel =
    nivel === 1
      ? 'Nível 1 de 3 · Grupos de produtos'
      : nivel === 2
        ? `Nível 2 de 3 · Subgrupos de ${pai?.grupo || ''}`
        : `Nível 3 de 3 · Produtos de ${filho?.grupo || ''}`

  const subtitulo =
    nivel === 1
      ? 'Visão consolidada das lojas selecionadas'
      : nivel === 2
        ? `${lista.length} subgrupos · ${brl(totais.mes)}`
        : `${lista.length} produtos · ${brl(totais.mes)} · CMV médio ${pct(totais.cmvPct, 1)}`

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-white" role="dialog" aria-modal="true">
      {/* --------- APP BAR --------- */}
      <header
        className="h-14 shrink-0 flex items-center gap-3 px-5 bg-white border-b"
        style={{ borderColor: '#E5E7EB' }}
      >
        <span
          className="w-7 h-7 rounded-lg grid place-items-center shrink-0"
          style={{ background: '#1F7A4D' }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="#fff" strokeWidth="2">
            <path d="M12 21V9" />
            <path d="M12 12c0-4 3-7 7-7 0 4-3 7-7 7Z" />
          </svg>
        </span>
        <span className="text-[14px] font-bold tracking-wide">CASAFRUTI</span>
        <span className="w-px h-5" style={{ background: '#E5E7EB' }} />
        <span className="text-[12.5px] text-gray-500">PGE · Portal de Gestão</span>

        <button
          type="button"
          onClick={onFechar}
          className="ml-auto p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
          title="Fechar (Esc)"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* --------- BARRA DE FILTROS --------- */}
      <div
        className="h-[60px] shrink-0 flex items-center gap-2 px-5 border-b"
        style={{ background: '#F9FAFB', borderColor: '#E5E7EB' }}
      >
        <span
          className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-white text-[12.5px]"
          style={{ border: '1px solid #E5E7EB' }}
        >
          <span className="text-gray-500">Loja ·</span>
          <span className="font-semibold">Casafruti Div. selecionadas</span>
          <span
            className="h-[19px] min-w-[19px] px-1 rounded-full text-[10.5px] font-bold grid place-items-center"
            style={{ background: '#F1F8F4', color: '#1F7A4D', border: '1px solid #CFE6DA' }}
          >
            +2
          </span>
        </span>
        <span
          className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-white text-[12.5px] font-semibold"
          style={{ border: '1px solid #E5E7EB' }}
        >
          {periodo}
        </span>
        <span
          className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-white text-[12.5px]"
          style={{ border: '1px solid #E5E7EB' }}
        >
          <span className="text-gray-500">Comparar:</span>
          <span className="font-semibold">A.A + M.A</span>
        </span>
        <button
          type="button"
          onClick={onFechar}
          className="ml-auto h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-white text-[12.5px] font-semibold"
          style={{ border: '1px solid #1F7A4D', color: '#1F7A4D' }}
        >
          Exportar
        </button>
      </div>

      {/* --------- BANNER DE CONTEXTO --------- */}
      <div className="px-5 pt-3 shrink-0">
        <div
          className="h-[84px] rounded-xl flex items-center gap-3.5 px-4"
          style={{ background: '#F1F8F4', border: '1px solid #CFE6DA' }}
        >
          <span
            className="w-[30px] h-[30px] rounded-full grid place-items-center text-[13px] font-bold text-white shrink-0"
            style={{ background: '#1F7A4D' }}
          >
            {nivel}
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-bold leading-tight">{rotuloNivel}</div>
            <div className="text-[12px] text-gray-500 mt-0.5">{subtitulo}</div>
          </div>
          <div className="ml-auto flex items-center h-11">
            <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
              <div
                className="text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: '#5A7A68' }}
              >
                {tituloCard}
              </div>
              <div className="text-[15px] font-bold tabular-nums mt-0.5">{brl(totais.mes)}</div>
            </div>
            <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
              <div
                className="text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: '#5A7A68' }}
              >
                {nivel === 3 ? 'Produtos' : nivel === 2 ? 'Subgrupos' : 'Grupos'}
              </div>
              <div className="text-[15px] font-bold tabular-nums mt-0.5">{lista.length}</div>
            </div>
            {nivel < 3 && (
              <>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    vs ano anterior
                  </div>
                  <div className="mt-0.5">
                    <VarChip v={totais.varAA} />
                  </div>
                </div>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    vs mês anterior
                  </div>
                  <div className="mt-0.5">
                    <VarChip v={totais.varMA} />
                  </div>
                </div>
              </>
            )}
            {nivel === 3 && (
              <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                <div
                  className="text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: '#5A7A68' }}
                >
                  CMV médio
                </div>
                <div className="mt-0.5">
                  <CmvCelula valor={totais.cmvPct} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* --------- BREADCRUMB --------- */}
      <nav className="h-10 shrink-0 flex items-center px-5 gap-1.5 text-[12px] text-gray-500">
        <button type="button" onClick={() => setNivel(1)} className="hover:text-gray-900">
          Início
        </button>
        <span className="text-gray-300">›</span>
        <button
          type="button"
          onClick={voltar}
          disabled={nivel === 1}
          className={cn(nivel === 1 ? 'text-gray-900 font-semibold' : 'hover:text-gray-900')}
        >
          Grupos
        </button>
        {pai && (
          <>
            <span className="text-gray-300">›</span>
            <button
              type="button"
              onClick={() => {
                setFilho(null)
                setNivel(2)
              }}
              className={cn(nivel === 2 ? 'text-gray-900 font-semibold' : 'hover:text-gray-900')}
            >
              {pai.grupo}
            </button>
          </>
        )}
        {filho && (
          <>
            <span className="text-gray-300">›</span>
            <span className="text-gray-900 font-semibold">{filho.grupo}</span>
          </>
        )}

        {nivel > 1 && (
          <button
            type="button"
            onClick={voltar}
            className="ml-auto inline-flex items-center gap-1 text-[11px] text-gray-600 hover:text-gray-900 px-2 py-1 rounded border"
            style={{ borderColor: '#E5E7EB' }}
          >
            <ArrowLeft className="h-3 w-3" />
            Voltar
          </button>
        )}
      </nav>

      {/* --------- CONTEÚDO --------- */}
      <div className="flex-1 min-h-0 overflow-auto px-5 pb-4">
        {carregando ? (
          <div className="pt-6">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11.5px] font-semibold text-gray-700 inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {nivel === 1
                  ? 'Carregando grupos'
                  : nivel === 2
                    ? 'Carregando subgrupos'
                    : 'Carregando produtos'}
              </span>
              <span className="text-[10.5px] text-gray-500 tabular-nums">{segundos}s</span>
            </div>
            <div
              className="relative h-5 w-full rounded-full overflow-hidden"
              style={{ background: '#E5E7EB' }}
            >
              <div
                className="h-full rounded-full flex items-center justify-center transition-all duration-300"
                style={{
                  width: Math.max(8, Math.min(92, Math.round((segundos / 40) * 92))) + '%',
                  background: '#1F7A4D',
                }}
              >
                <span className="text-[10px] font-bold text-white tabular-nums">
                  {Math.max(8, Math.min(92, Math.round((segundos / 40) * 92)))}%
                </span>
              </div>
            </div>
          </div>
        ) : erro ? (
          <div
            className="mt-3 p-2.5 rounded-lg text-[11.5px]"
            style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
          >
            {erro}
          </div>
        ) : lista.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-gray-400">
            Nenhum registro neste nível para o período.
          </div>
        ) : (
          <div
            className="rounded-xl overflow-hidden bg-white"
            style={{ border: '1px solid #E5E7EB' }}
          >
            {nivel === 3 ? (
              <GridConfiguravel
                generico={null as unknown as any}
                id={'novo-prod-' + tipo + '-' + (filho?.codgrupo || '')}
                colunas={colunasProduto}
                linhas={produtos || []}
                chaveLinha={(p: any) => String(p.codprod)}
                vazio="Nenhum produto no período."
                onRowClick={undefined}
                rodapePorColuna={{
                  codprod: `TOTAL (${lista.length})`,
                  produto: '',
                  qtd: num(totais.qtd, 2),
                  custo_medio: totais.qtd ? brl(totais.cmv / totais.qtd) : '—',
                  venda_media: totais.qtd ? brl(totais.mes / totais.qtd) : '—',
                  partic: '100,00%',
                  cmv_reais: brl(totais.cmv),
                  mes: brl(totais.mes),
                  cmv_pct: pct(totais.cmvPct, 2),
                  aa: '',
                  vaa: '',
                  ma: '',
                  vma: '',
                }}
              />
            ) : (
              <GridConfiguravel
                generico={null as unknown as LinhaGrupo}
                id={'novo-grupo-' + tipo + '-n' + nivel + '-' + (pai?.codgrupo || 'raiz')}
                colunas={colunasGrupo}
                linhas={lista as LinhaGrupo[]}
                chaveLinha={(g) => String(g.codgrupo)}
                vazio="Nenhum grupo com movimento no período."
                onRowClick={(g) => {
                  if (nivel === 1) void abrirPai(g)
                  else void abrirFilho(g)
                }}
                rodapePorColuna={{
                  grupo: `TOTAL (${lista.length} ${nivel === 1 ? 'grupos' : 'subgrupos'})`,
                  partic: '100,00%',
                  mes: brl(totais.mes),
                  aa: brl(totais.aa),
                  vaa: pct(totais.varAA),
                  ma: brl(totais.ma),
                  vma: pct(totais.varMA),
                  delta: '',
                }}
              />
            )}
          </div>
        )}

        <div className="mt-2 text-[10px] text-gray-400">
          Fonte: ERP · valores = total − desconto · clique na linha desce de nível
        </div>
      </div>
    </div>
  )
}

export default DetalheGruposNovo
