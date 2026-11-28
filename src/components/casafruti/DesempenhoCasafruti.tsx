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
  Tag,
  X,
  Maximize2,
  Minimize2,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel } from '@/components/common/GridConfiguravel'
import { cn } from '@/lib/utils'

/**
 * DESEMPENHO CASAFRUTI — CARDS + DETALHE EM 2 NÍVEIS (27/11/2026)
 *
 * Origem: TGFCAB + TGFITE (Sankhya nativo, nenhuma tabela AD_*).
 *
 * REGRAS CONFERIDAS CONTRA AS SQLs OFICIAIS DO ERP:
 *  · TOPs de venda: 1101, 1154, 1156
 *  · Valor: SUM(VLRTOT) − SUM(VLRDESC), idêntico a VLRNOTA
 *  · Cupom = COUNT(NUNOTA); Ticket = valor ÷ cupons
 *  · Participação: valor do grupo ÷ total da lista × 100
 *  · Consolidado e grade = SÓ LOJAS; o CD fica em faixa própria
 *
 * Detalhe em 3 níveis: grupo PAI → subgrupos → produtos (duplo clique).
 */
interface Kpis {
  faturamento: number
  faturamento_aa: number
  faturamento_ma: number
  quantidade_kg: number
  preco_medio: number | null
  preco_ma: number | null
  cupons: number
  cupons_ma: number
  ticket_medio: number | null
  ticket_ma: number | null
  cmv_valor: number
  cmv_parcial: number | null
  cmv_ma: number | null
  cresc_aa: number | null
  cresc_ma: number | null
  cupons_aa: number | null
  cupons_var_ma: number | null
  lojas: number
  cds: number
  escopo?: string
}

interface LojaDes {
  codemp: number
  loja: string
  tipo: string
  faturamento: number
  faturamento_ma: number | null
  quantidade: number
  preco_medio: number | null
  preco_ma: number | null
  cupons: number
  cupons_ma: number | null
  ticket_medio: number | null
  ticket_ma: number | null
  custo: number
  cmv_parcial: number | null
  cmv_ma: number | null
  cresc_aa: number | null
  cresc_ma: number | null
}

interface GrupoDes {
  codgrupo: number
  grupo: string
  partic_mes?: number | null
  faturamento_mes: number
  faturamento_aa: number
  faturamento_ma: number
  var_aa: number | null
  var_ma: number | null
  cmv_mes: number | null
  cmv_aa: number | null
  cmv_ma: number | null
  cmv_var_aa: number | null
  cmv_var_ma: number | null
  cupons_mes: number
  cupons_aa: number
  cupons_ma: number
  cupons_var_aa: number | null
  cupons_var_ma: number | null
  ticket_mes: number | null
  ticket_aa: number | null
  ticket_ma: number | null
  ticket_var_aa: number | null
  ticket_var_ma: number | null
  preco_mes: number | null
  preco_aa: number | null
  preco_ma: number | null
  preco_var_aa: number | null
  preco_var_ma: number | null
  qtd_mes: number
  qtd_aa: number
  qtd_ma: number
}

interface CdResumo {
  faturamento: number
  cupons: number
  cmv_parcial: number | null
}

type TipoDetalhe = 'faturamento' | 'cmv' | 'cupons' | 'ticket' | 'preco'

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
const varTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : (v >= 0 ? '+' : '') + v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'

/** Card do topo: altura uniforme, sem corte. */
function Card({
  titulo,
  valor,
  sub,
  variacao,
  icon: Icon,
  cor,
  onClick,
}: {
  titulo: string
  valor: string
  sub?: string
  variacao?: number | null
  icon: any
  cor: string
  onClick?: () => void
}) {
  const Tag2 = (onClick ? 'button' : 'div') as any
  const positivo = variacao !== null && variacao !== undefined && variacao >= 0
  return (
    <Tag2
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'bg-white rounded-xl border p-3 h-full min-h-[104px] flex flex-col text-left',
        onClick && 'hover:shadow-md hover:border-gray-300 transition-all cursor-pointer',
      )}
      style={{ borderColor: '#e5e7eb' }}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500 leading-tight min-w-0">
          {titulo}
        </div>
        <span
          className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
          style={{ background: cor + '18', color: cor }}
        >
          <Icon className="h-3 w-3" />
        </span>
      </div>
      <div className="flex-1 flex items-center mt-1">
        <div className="text-[15px] font-bold text-gray-900 tabular-nums leading-tight break-words w-full">
          {valor}
        </div>
      </div>
      <div className="flex items-center gap-1 mt-1 text-[9.5px] min-h-[13px] flex-wrap">
        {variacao !== null && variacao !== undefined && (
          <span
            className="inline-flex items-center gap-0.5 font-semibold tabular-nums shrink-0"
            style={{ color: positivo ? '#047857' : '#b91c1c' }}
          >
            {positivo ? (
              <TrendingUp className="h-2.5 w-2.5" />
            ) : (
              <TrendingDown className="h-2.5 w-2.5" />
            )}
            {positivo ? '+' : ''}
            {variacao.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
          </span>
        )}
        {sub && <span className="text-gray-400 truncate min-w-0">{sub}</span>}
      </div>
    </Tag2>
  )
}

export function DesempenhoCasafruti({
  ano,
  mes,
  cardsExtra,
}: {
  ano: number
  mes: number
  /** cards operacionais injetados pela página, na mesma faixa do topo */
  cardsExtra?: React.ReactNode
}) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)
  const [detalhe, setDetalhe] = useState<TipoDetalhe | null>(null)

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

  const k: Kpis | null = dados?.kpis || null
  const cd: CdResumo | null = dados?.cd_resumo || null
  const lojas: LojaDes[] = (dados?.lojas || []).filter((l: LojaDes) => l.tipo === 'LOJA')
  const cacheHit = dados?.cache?.hit

  const tot = lojas.reduce(
    (a, l) => {
      a.fat += l.faturamento || 0
      a.fatMA += l.faturamento_ma || 0
      a.cup += l.cupons || 0
      a.cupMA += l.cupons_ma || 0
      a.custo += l.custo || 0
      return a
    },
    { fat: 0, fatMA: 0, cup: 0, cupMA: 0, custo: 0 },
  )
  const totCmv = tot.fat ? (tot.custo / tot.fat) * 100 : null
  const totTicket = tot.cup ? tot.fat / tot.cup : null
  const totTicketMA = tot.cupMA ? tot.fatMA / tot.cupMA : null
  const totVarMA = tot.fatMA ? ((tot.fat - tot.fatMA) / tot.fatMA) * 100 : null

  return (
    <div className="space-y-3">
      {carregando && !dados ? (
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-center gap-2 text-gray-500 text-[12px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Calculando o desempenho das lojas…
            <span className="text-gray-400">a primeira abertura pode levar ~1 min</span>
          </div>
        </div>
      ) : erro && !dados ? (
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
          <div className="flex items-start gap-2 text-[12px] text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Desempenho Casafruti: {erro}</span>
          </div>
        </div>
      ) : (
        k && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 items-stretch">
            <Card
              titulo="Faturamento"
              valor={brlMil(k.faturamento)}
              variacao={k.cresc_aa}
              sub={`M.A ${brlMil(k.faturamento_ma)}`}
              icon={DollarSign}
              cor="#14532d"
              onClick={() => setDetalhe('faturamento')}
            />
            <Card
              titulo="CMV"
              valor={pctTxt(k.cmv_parcial)}
              sub={`M.A ${pctTxt(k.cmv_ma)}`}
              icon={Percent}
              cor="#b45309"
              onClick={() => setDetalhe('cmv')}
            />
            <Card
              titulo="Cupons"
              valor={num(k.cupons)}
              variacao={k.cupons_aa}
              sub={`M.A ${num(k.cupons_ma)}`}
              icon={Receipt}
              cor="#1d4ed8"
              onClick={() => setDetalhe('cupons')}
            />
            <Card
              titulo="Ticket médio"
              valor={brl(k.ticket_medio)}
              sub={`M.A ${brl(k.ticket_ma)}`}
              icon={ShoppingCart}
              cor="#7c3aed"
              onClick={() => setDetalhe('ticket')}
            />
            <Card
              titulo="Preço médio"
              valor={brl(k.preco_medio)}
              sub={`M.A ${brl(k.preco_ma)}`}
              icon={Tag}
              cor="#0f766e"
              onClick={() => setDetalhe('preco')}
            />
          </div>
        )
      )}

      {cardsExtra && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 items-stretch">
          {cardsExtra}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-gray-500">
        <span>
          {k?.lojas || 0} lojas no consolidado · CD fora dos totais
          {cd ? ` (${brlMil(cd.faturamento)} só para referência)` : ''}
        </span>
        <button
          type="button"
          onClick={() => void carregar(true)}
          className="inline-flex items-center gap-1 underline hover:text-gray-700"
        >
          <RefreshCw className="h-3 w-3" />
          {cacheHit ? 'Recalcular' : 'Atualizar'}
        </button>
      </div>

      {/* ---- GRADE DE LOJAS: configurável (reordenar, redimensionar,
              ordenar, exibir/ocultar/renomear) ---- */}
      {lojas.length > 0 && (
        <GridConfiguravel<LojaDes>
          id="casafruti-lojas"
          linhas={lojas}
          chaveLinha={(l) => String(l.codemp)}
          vazio="Nenhuma loja com movimento no período."
          rodape={
            <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
              <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                TOTAL ({lojas.length} lojas)
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                {brl(tot.fat)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-semibold text-gray-600">
                {brl(tot.fatMA)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                {num(tot.cup)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-semibold text-gray-600">
                {num(tot.cupMA)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                {brl(totTicket)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-semibold text-gray-600">
                {brl(totTicketMA)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                {pctTxt(totCmv)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-semibold text-gray-600">
                {pctTxt(k?.cmv_ma)}
              </td>
              <td
                className="px-2 py-2 text-right tabular-nums font-bold text-[10.5px]"
                style={{ color: (totVarMA || 0) >= 0 ? '#047857' : '#b91c1c' }}
              >
                {varTxt(totVarMA)}
              </td>
            </tr>
          }
          colunas={[
            {
              key: 'loja',
              titulo: 'Loja',
              largura: 190,
              min: 110,
              fixa: true,
              render: (l) => (
                <span className="text-gray-900 font-medium truncate block" title={l.loja}>
                  {l.codemp} · {l.loja}
                </span>
              ),
              valorOrdenacao: (l) => l.loja,
            },
            {
              key: 'faturamento',
              titulo: 'Faturamento',
              largura: 130,
              min: 90,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-800">{brl(l.faturamento)}</span>
              ),
              valorOrdenacao: (l) => l.faturamento,
            },
            {
              key: 'faturamento_ma',
              titulo: 'Fatur. M.A',
              largura: 120,
              min: 85,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-500">{brl(l.faturamento_ma)}</span>
              ),
              valorOrdenacao: (l) => l.faturamento_ma,
            },
            {
              key: 'cupons',
              titulo: 'Cupons',
              largura: 85,
              min: 70,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-600">{num(l.cupons)}</span>,
              valorOrdenacao: (l) => l.cupons,
            },
            {
              key: 'cupons_ma',
              titulo: 'Cup. M.A',
              largura: 85,
              min: 70,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{num(l.cupons_ma)}</span>,
              valorOrdenacao: (l) => l.cupons_ma,
            },
            {
              key: 'ticket',
              titulo: 'Ticket',
              largura: 90,
              min: 75,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">{brl(l.ticket_medio)}</span>
              ),
              valorOrdenacao: (l) => l.ticket_medio,
            },
            {
              key: 'ticket_ma',
              titulo: 'Ticket M.A',
              largura: 95,
              min: 80,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{brl(l.ticket_ma)}</span>,
              valorOrdenacao: (l) => l.ticket_ma,
            },
            {
              key: 'cmv',
              titulo: 'CMV',
              largura: 75,
              min: 65,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-700">{pctTxt(l.cmv_parcial)}</span>
              ),
              valorOrdenacao: (l) => l.cmv_parcial,
            },
            {
              key: 'cmv_ma',
              titulo: 'CMV M.A',
              largura: 80,
              min: 70,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{pctTxt(l.cmv_ma)}</span>,
              valorOrdenacao: (l) => l.cmv_ma,
            },
            {
              key: 'cresc_aa',
              titulo: 'A.A',
              largura: 70,
              min: 60,
              alinhamento: 'right',
              render: (l) => (
                <span
                  className="tabular-nums font-semibold text-[10.5px]"
                  style={{
                    color:
                      l.cresc_aa === null ? '#9ca3af' : l.cresc_aa >= 0 ? '#047857' : '#b91c1c',
                  }}
                >
                  {varTxt(l.cresc_aa)}
                </span>
              ),
              valorOrdenacao: (l) => l.cresc_aa,
            },
          ]}
        />
      )}

      <div className="text-[10px] text-gray-400">
        Fonte: TGFCAB.VLRNOTA · TGFITE.QTDNEG · TOPs 1101/1154/1156 · sem tabelas AD_*. Grade e
        cards somente lojas; o CD fica fora dos totais.
      </div>

      {detalhe && (
        <DetalheGrupo
          tipo={detalhe}
          periodo={`${String(mes).padStart(2, '0')}/${ano}`}
          comparativos={dados?.comparativos}
          onFechar={() => setDetalhe(null)}
          ano={ano}
          mes={mes}
        />
      )}
    </div>
  )
}

const META_DETALHE: Record<
  TipoDetalhe,
  {
    titulo: string
    cMes: string
    cAA: string
    cMA: string
    fmt: 'moeda' | 'num' | 'pct'
    cor: string
  }
> = {
  faturamento: {
    titulo: 'Faturamento por grupo de produtos',
    cMes: 'R$ Mês',
    cAA: 'R$ A.A',
    cMA: 'R$ M.A',
    fmt: 'moeda',
    cor: '#14532d',
  },
  cmv: {
    titulo: 'CMV por grupo de produtos',
    cMes: 'CMV Mês',
    cAA: 'CMV A.A',
    cMA: 'CMV M.A',
    fmt: 'pct',
    cor: '#b45309',
  },
  cupons: {
    titulo: 'Cupons por grupo de produtos',
    cMes: 'Cupons Mês',
    cAA: 'Cupons A.A',
    cMA: 'Cupons M.A',
    fmt: 'num',
    cor: '#1d4ed8',
  },
  ticket: {
    titulo: 'Ticket médio por grupo de produtos',
    cMes: 'Ticket Mês',
    cAA: 'Ticket A.A',
    cMA: 'Ticket M.A',
    fmt: 'moeda',
    cor: '#7c3aed',
  },
  preco: {
    titulo: 'Preço médio por grupo de produtos',
    cMes: 'R$ Médio Mês',
    cAA: 'R$ Médio A.A',
    cMA: 'R$ Médio M.A',
    fmt: 'moeda',
    cor: '#0f766e',
  },
}

function DetalheGrupo({
  tipo,
  periodo,
  comparativos,
  onFechar,
  ano,
  mes,
}: {
  tipo: TipoDetalhe
  periodo: string
  comparativos?: { aa?: string; ma?: string }
  onFechar: () => void
  ano: number
  mes: number
}) {
  const [telaCheia, setTelaCheia] = useState(false)
  const meta = META_DETALHE[tipo]

  // NÍVEL 1 = grupo PAI, vindo de /grupos-arvore?nivel=pai
  const [nivel1, setNivel1] = useState<GrupoDes[] | null>(null)
  const [carregandoN1, setCarregandoN1] = useState(true)
  const [erroN1, setErroN1] = useState('')

  // NÍVEL 2 = subgrupos do pai
  const [paiAberto, setPaiAberto] = useState<GrupoDes | null>(null)
  const [subgrupos, setSubgrupos] = useState<GrupoDes[] | null>(null)
  const [carregandoSub, setCarregandoSub] = useState(false)
  const [erroSub, setErroSub] = useState('')

  // NÍVEL 3 = produtos do subgrupo
  const [grupoAberto, setGrupoAberto] = useState<GrupoDes | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [erroProd, setErroProd] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregandoN1(true)
      setErroN1('')
      try {
        const r = (await pb.send(
          `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=pai&tipo=${tipo}`,
          { method: 'GET' },
        )) as any
        if (vivo) setNivel1(r?.grupos || [])
      } catch (e: any) {
        if (vivo) setErroN1(e?.message || String(e))
      } finally {
        if (vivo) setCarregandoN1(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes, tipo])

  const abrirSubgrupos = async (g: GrupoDes) => {
    if (paiAberto && paiAberto.codgrupo === g.codgrupo) {
      setPaiAberto(null)
      setSubgrupos(null)
      setGrupoAberto(null)
      setProdutos(null)
      return
    }
    setPaiAberto(g)
    setSubgrupos(null)
    setErroSub('')
    setGrupoAberto(null)
    setProdutos(null)
    setCarregandoSub(true)
    try {
      const r = (await pb.send(
        `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=filho&pai=${g.codgrupo}&tipo=${tipo}`,
        { method: 'GET' },
      )) as any
      setSubgrupos(r?.grupos || [])
    } catch (e: any) {
      setErroSub(e?.message || String(e))
    } finally {
      setCarregandoSub(false)
    }
  }

  const abrirProdutos = async (g: GrupoDes) => {
    setGrupoAberto(g)
    setProdutos(null)
    setErroProd('')
    setCarregandoProd(true)
    try {
      const r = (await pb.send(
        `/backend/v1/casafruti/grupo-produtos?ano=${ano}&mes=${mes}&grupo=${g.codgrupo}&tipo=${tipo}`,
        { method: 'GET' },
      )) as any
      setProdutos(r?.produtos || [])
    } catch (e: any) {
      setErroProd(e?.message || String(e))
    } finally {
      setCarregandoProd(false)
    }
  }

  const listaAtiva: GrupoDes[] = paiAberto ? subgrupos || [] : nivel1 || []

  const fmt = (v: number | null | undefined) => {
    if (v === null || v === undefined) return '—'
    if (meta.fmt === 'moeda') return brl(v)
    if (meta.fmt === 'pct') return pctTxt(v)
    return num(v)
  }

  const valorDe = (g: GrupoDes) => {
    if (tipo === 'faturamento')
      return {
        mes: g.faturamento_mes,
        aa: g.faturamento_aa,
        ma: g.faturamento_ma,
        vAA: g.var_aa,
        vMA: g.var_ma,
      }
    if (tipo === 'cmv')
      return { mes: g.cmv_mes, aa: g.cmv_aa, ma: g.cmv_ma, vAA: g.cmv_var_aa, vMA: g.cmv_var_ma }
    if (tipo === 'cupons')
      return {
        mes: g.cupons_mes,
        aa: g.cupons_aa,
        ma: g.cupons_ma,
        vAA: g.cupons_var_aa,
        vMA: g.cupons_var_ma,
      }
    if (tipo === 'ticket')
      return {
        mes: g.ticket_mes,
        aa: g.ticket_aa,
        ma: g.ticket_ma,
        vAA: g.ticket_var_aa,
        vMA: g.ticket_var_ma,
      }
    return {
      mes: g.preco_mes,
      aa: g.preco_aa,
      ma: g.preco_ma,
      vAA: g.preco_var_aa,
      vMA: g.preco_var_ma,
    }
  }

  const totalFat = listaAtiva.reduce((a, g) => a + (g.faturamento_mes || 0), 0)

  const pct = (v: number | null | undefined) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
      onClick={onFechar}
    >
      <div
        className={cn(
          'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
          telaCheia ? 'max-w-none h-screen rounded-none' : 'max-w-[1240px] max-h-[90vh] rounded-lg',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900">{meta.titulo}</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Casafruti · {periodo} · A.A {comparativos?.aa || '—'} · M.A{' '}
                {comparativos?.ma || '—'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setTelaCheia((v) => !v)}
                className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
                title={telaCheia ? 'Restaurar' : 'Maximizar'}
              >
                {telaCheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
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
          </div>

          {paiAberto && (
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setPaiAberto(null)
                  setSubgrupos(null)
                  setGrupoAberto(null)
                  setProdutos(null)
                }}
                className="h-6 px-2 rounded border text-[10.5px] text-gray-600 hover:bg-gray-50"
                style={{ borderColor: '#d1d5db' }}
              >
                ← Todos os grupos
              </button>
              <span className="text-[11px] text-gray-600">
                Subgrupos de <strong className="text-gray-900">{paiAberto.grupo}</strong>
              </span>
              {carregandoSub && <Loader2 className="h-3 w-3 animate-spin text-gray-400" />}
              {erroSub && <span className="text-[10.5px] text-red-700">{erroSub}</span>}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto">
          {carregandoN1 && (
            <div className="flex items-center gap-2 py-12 justify-center text-[12px] text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando os grupos…
            </div>
          )}

          {erroN1 && (
            <div className="m-3 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erroN1}
            </div>
          )}

          {!carregandoN1 && !erroN1 && (
            <GridConfiguravel<GrupoDes>
              id={'casafruti-grupos-' + tipo}
              linhas={listaAtiva}
              alturaMax={560}
              chaveLinha={(g) => String(g.codgrupo) + '-' + (paiAberto ? 'f' : 'p')}
              vazio="Nenhum grupo com movimento no período."
              rodape={
                <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                  <td className="px-2 py-2 font-bold text-gray-700">
                    TOTAL ({listaAtiva.length} {paiAberto ? 'subgrupos' : 'grupos'})
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                    100,00%
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                    {tipo === 'faturamento' ? brl(totalFat) : '—'}
                  </td>
                  <td className="px-2 py-2" />
                  <td className="px-2 py-2" />
                  <td className="px-2 py-2" />
                </tr>
              }
              colunas={[
                {
                  key: 'grupo',
                  titulo: paiAberto ? 'Subgrupo' : 'Grupo pai de produtos',
                  largura: 250,
                  min: 140,
                  fixa: true,
                  render: (g) => (
                    <div className="min-w-0">
                      <div className="text-gray-900 truncate" title={g.grupo}>
                        {g.grupo}
                      </div>
                      <div className="text-[9px] text-gray-400 leading-tight">
                        {paiAberto ? 'duplo clique: produtos' : 'duplo clique: subgrupos'}
                      </div>
                    </div>
                  ),
                  valorOrdenacao: (g) => g.grupo,
                },
                {
                  key: 'partic',
                  titulo: '% Part.',
                  largura: 85,
                  min: 70,
                  alinhamento: 'right',
                  render: (g) => (
                    <span className="tabular-nums text-gray-600">
                      {pct(totalFat ? ((g.faturamento_mes || 0) / totalFat) * 100 : null)}
                    </span>
                  ),
                  valorOrdenacao: (g) => g.faturamento_mes,
                },
                ...(['mes', 'aa', 'var_aa', 'ma', 'var_ma'] as const).map((campo) => {
                  const rotulos: Record<string, string> = {
                    mes: meta.cMes,
                    aa: meta.cAA,
                    var_aa: '% var a.a',
                    ma: meta.cMA,
                    var_ma: '% var m.a',
                  }
                  const ehVar = campo === 'var_aa' || campo === 'var_ma'
                  return {
                    key: campo,
                    titulo: rotulos[campo],
                    largura: ehVar ? 85 : 125,
                    min: 70,
                    alinhamento: 'right' as const,
                    render: (g: GrupoDes) => {
                      const r = valorDe(g)
                      const v =
                        campo === 'mes'
                          ? r.mes
                          : campo === 'aa'
                            ? r.aa
                            : campo === 'ma'
                              ? r.ma
                              : campo === 'var_aa'
                                ? r.vAA
                                : r.vMA
                      if (ehVar) {
                        return (
                          <span
                            className="tabular-nums font-semibold"
                            style={{ color: (v || 0) >= 0 ? '#047857' : '#b91c1c' }}
                          >
                            {varTxt(v as number | null)}
                          </span>
                        )
                      }
                      return (
                        <span
                          className={cn(
                            'tabular-nums',
                            campo === 'mes' ? 'font-semibold text-gray-900' : 'text-gray-600',
                          )}
                        >
                          {fmt(v as number | null)}
                        </span>
                      )
                    },
                    valorOrdenacao: (g: GrupoDes) => {
                      const r = valorDe(g)
                      return campo === 'mes'
                        ? r.mes
                        : campo === 'aa'
                          ? r.aa
                          : campo === 'ma'
                            ? r.ma
                            : campo === 'var_aa'
                              ? r.vAA
                              : r.vMA
                    },
                  }
                }),
              ]}
              // duplo clique na linha
              // (o componente repassa via onDoubleClickLinha abaixo)
              {...({
                onDoubleClickLinha: (g: GrupoDes) => {
                  if (paiAberto) void abrirProdutos(g)
                  else void abrirSubgrupos(g)
                },
              } as any)}
            />
          )}
        </div>

        {/* ---- PRODUTOS DO SUBGRUPO ---- */}
        {grupoAberto && (
          <div
            className="border-t px-4 py-3 shrink-0 max-h-[42%] overflow-auto"
            style={{ borderColor: '#e5e7eb', background: '#fbfcfd' }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="text-[12px] font-bold text-gray-900">
                Produtos · {grupoAberto.grupo}
                {carregandoProd && (
                  <Loader2 className="h-3 w-3 animate-spin inline ml-1.5 text-gray-400" />
                )}
              </div>
              <div className="flex items-center gap-2">
                {produtos && (
                  <span className="text-[10.5px] text-gray-500 tabular-nums">
                    {num(produtos.length, 0)} produtos
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGrupoAberto(null)
                    setProdutos(null)
                  }}
                  className="text-[10.5px] underline text-gray-500 hover:text-gray-700"
                >
                  fechar
                </button>
              </div>
            </div>

            {erroProd && <div className="text-[11px] text-red-700 py-1">{erroProd}</div>}

            {!carregandoProd && produtos && (
              <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                <thead className="sticky top-0 bg-gray-50">
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <th
                      className="text-left px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '28%' }}
                    >
                      Produto
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '8%' }}
                    >
                      % Part.
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '16%' }}
                    >
                      {meta.cMes}
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '16%' }}
                    >
                      {meta.cAA}
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '10%' }}
                    >
                      % var a.a
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '16%' }}
                    >
                      {meta.cMA}
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '10%' }}
                    >
                      % var m.a
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const totProd = produtos.reduce((a, p) => a + (p.faturamento_mes || 0), 0)
                    return produtos.map((p: any) => {
                      const r =
                        tipo === 'faturamento'
                          ? {
                              mes: p.faturamento_mes,
                              aa: p.faturamento_aa,
                              ma: p.faturamento_ma,
                              vAA: p.var_aa,
                              vMA: p.var_ma,
                            }
                          : tipo === 'cmv'
                            ? {
                                mes: p.cmv_mes,
                                aa: p.cmv_aa,
                                ma: p.cmv_ma,
                                vAA: p.cmv_var_aa,
                                vMA: p.cmv_var_ma,
                              }
                            : tipo === 'cupons'
                              ? {
                                  mes: p.cupons_mes,
                                  aa: p.cupons_aa,
                                  ma: p.cupons_ma,
                                  vAA: p.cupons_var_aa,
                                  vMA: p.cupons_var_ma,
                                }
                              : tipo === 'ticket'
                                ? {
                                    mes: p.ticket_mes,
                                    aa: p.ticket_aa,
                                    ma: p.ticket_ma,
                                    vAA: p.ticket_var_aa,
                                    vMA: p.ticket_var_ma,
                                  }
                                : {
                                    mes: p.preco_mes,
                                    aa: p.preco_aa,
                                    ma: p.preco_ma,
                                    vAA: p.preco_var_aa,
                                    vMA: p.preco_var_ma,
                                  }
                      return (
                        <tr key={p.codprod} style={{ borderBottom: '1px solid #f3f4f6' }}>
                          <td className="px-2 py-1 text-gray-900 truncate" title={p.produto}>
                            {p.codprod} · {p.produto}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-gray-600">
                            {pct(totProd ? ((p.faturamento_mes || 0) / totProd) * 100 : null)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums font-semibold text-gray-900">
                            {fmt(r.mes)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-gray-600">
                            {fmt(r.aa)}
                          </td>
                          <td
                            className="px-2 py-1 text-right tabular-nums font-semibold"
                            style={{ color: (r.vAA || 0) >= 0 ? '#047857' : '#b91c1c' }}
                          >
                            {varTxt(r.vAA)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-gray-600">
                            {fmt(r.ma)}
                          </td>
                          <td
                            className="px-2 py-1 text-right tabular-nums font-semibold"
                            style={{ color: (r.vMA || 0) >= 0 ? '#047857' : '#b91c1c' }}
                          >
                            {varTxt(r.vMA)}
                          </td>
                        </tr>
                      )
                    })
                  })()}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <span>Fonte: TGFCAB + TGFITE · TOPs 1101/1154/1156 · valor = VLRTOT − VLRDESC</span>
          <span>Duplo clique: grupo pai → subgrupos · subgrupo → produtos</span>
        </div>
      </div>
    </div>
  )
}
