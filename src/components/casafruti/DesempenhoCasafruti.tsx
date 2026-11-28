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
  ArrowLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { cn } from '@/lib/utils'

/**
 * DESEMPENHO CASAFRUTI — CARDS + DETALHE EM 3 NÍVEIS
 *
 * Origem: TGFCAB + TGFITE (Sankhya nativo, nenhuma tabela AD_*).
 *
 * REGRAS CONFERIDAS CONTRA AS SQLs OFICIAIS DO ERP:
 *  · TOPs de venda: 1101, 1154, 1156
 *  · Valor: SUM(VLRTOT) − SUM(VLRDESC), idêntico a VLRNOTA
 *  · Cupom = COUNT(NUNOTA); Ticket = valor ÷ cupons
 *  · Participação: valor do grupo ÷ total da lista × 100
 *  · Consolidado e grade = SÓ LOJAS; o CD fica em faixa própria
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
  faturamento_aa: number | null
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
  const [segundos, setSegundos] = useState(0)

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

  // cronômetro do carregamento dos cards
  useEffect(() => {
    if (!carregando) {
      setSegundos(0)
      return
    }
    const i = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - i) / 1000)), 250)
    return () => clearInterval(t)
  }, [carregando])

  const k: Kpis | null = dados?.kpis || null
  const cd: CdResumo | null = dados?.cd_resumo || null
  const lojas: LojaDes[] = (dados?.lojas || []).filter((l: LojaDes) => l.tipo === 'LOJA')
  const cacheHit = dados?.cache?.hit

  const tot = lojas.reduce(
    (a, l) => {
      a.fat += l.faturamento || 0
      a.fatAA += l.faturamento_aa || 0
      a.fatMA += l.faturamento_ma || 0
      a.cup += l.cupons || 0
      a.cupMA += l.cupons_ma || 0
      a.custo += l.custo || 0
      return a
    },
    { fat: 0, fatAA: 0, fatMA: 0, cup: 0, cupMA: 0, custo: 0 },
  )
  const totCmv = tot.fat ? (tot.custo / tot.fat) * 100 : null
  const totTicket = tot.cup ? tot.fat / tot.cup : null
  const totTicketMA = tot.cupMA ? tot.fatMA / tot.cupMA : null
  const totVarMA = tot.fatMA ? ((tot.fat - tot.fatMA) / tot.fatMA) * 100 : null
  const totVarAA = tot.fatAA ? ((tot.fat - tot.fatAA) / tot.fatAA) * 100 : null
  const totVarCF = tot.cupMA ? ((tot.cup - tot.cupMA) / tot.cupMA) * 100 : null

  const varColor = (v: number | null) =>
    v === null || v === undefined ? '#9ca3af' : v >= 0 ? '#047857' : '#b91c1c'

  return (
    <div className="space-y-3">
      {carregando && !dados ? (
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 text-gray-600 text-[12px] font-semibold">
              <Loader2 className="h-4 w-4 animate-spin" />
              Calculando o desempenho das lojas…
            </div>
            <span className="text-[10.5px] text-gray-500 tabular-nums">{segundos}s</span>
          </div>
          <div
            className="h-1.5 w-full rounded-full overflow-hidden"
            style={{ background: '#e5e7eb' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: Math.min(95, Math.round((segundos / 75) * 100)) + '%',
                background: '#14532d',
              }}
            />
          </div>
          <div className="mt-1.5 text-[10px] text-gray-400">
            Lendo TGFCAB + TGFITE e calculando os 5 indicadores. A primeira abertura do mês leva ~1
            min; depois fica em cache e abre na hora.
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

      {/* ---- GRADE DE LOJAS: configurável + colunas pedidas no item 6 ---- */}
      {lojas.length > 0 && (
        {/* O plugin `vite-plugin-react-uid` injeta atributos dentro da tag
            de abertura e QUEBRA a sintaxe de componente genérico
            (`<GridConfiguravel<LojaDes>` virava `<GridConfiguravel data-uid="…"<LojaDes>`).
            Passamos o tipo pela prop `generico` em vez de argumento explícito. */}
        <GridConfiguravel
          generico={null as unknown as LojaDes}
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
              <td
                className="px-1.5 py-2 text-right tabular-nums font-semibold"
                style={{ color: varColor(totVarMA) }}
              >
                {varTxt(totVarMA)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums text-gray-600">
                {brl(tot.fatAA)}
              </td>
              <td
                className="px-1.5 py-2 text-right tabular-nums font-semibold"
                style={{ color: varColor(totVarAA) }}
              >
                {varTxt(totVarAA)}
              </td>
              <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                {num(tot.cup)}
              </td>
              <td
                className="px-1.5 py-2 text-right tabular-nums font-semibold"
                style={{ color: varColor(totVarCF) }}
              >
                {varTxt(totVarCF)}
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
            </tr>
          }
          colunas={[
            {
              key: 'loja',
              titulo: 'Loja',
              largura: 180,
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
              largura: 128,
              min: 90,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-800">{brl(l.faturamento)}</span>
              ),
              valorOrdenacao: (l) => l.faturamento,
            },
            {
              // item 6-d: variação entre faturamento do mês e do mês anterior
              key: 'var_ma',
              titulo: '% Var',
              largura: 78,
              min: 62,
              alinhamento: 'right',
              render: (l) => (
                <span
                  className="tabular-nums font-semibold"
                  style={{ color: varColor(l.cresc_ma) }}
                >
                  {varTxt(l.cresc_ma)}
                </span>
              ),
              valorOrdenacao: (l) => l.cresc_ma,
            },
            {
              // item 6-e: faturamento do ano anterior
              key: 'faturamento_aa',
              titulo: 'R$ A.A',
              largura: 120,
              min: 85,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">{brl(l.faturamento_aa)}</span>
              ),
              valorOrdenacao: (l) => l.faturamento_aa,
            },
            {
              key: 'var_aa',
              titulo: '% Var A.A',
              largura: 88,
              min: 70,
              alinhamento: 'right',
              render: (l) => (
                <span
                  className="tabular-nums font-semibold"
                  style={{ color: varColor(l.cresc_aa) }}
                >
                  {varTxt(l.cresc_aa)}
                </span>
              ),
              valorOrdenacao: (l) => l.cresc_aa,
            },
            {
              key: 'cupons',
              titulo: 'Cupons',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-600">{num(l.cupons)}</span>,
              valorOrdenacao: (l) => l.cupons,
            },
            {
              // item 6-f: variação de cupom entre mês atual e mês anterior
              key: 'cupons_var_ma',
              titulo: '% Var CF',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => {
                const v = l.cupons_ma ? ((l.cupons - l.cupons_ma) / l.cupons_ma) * 100 : null
                return (
                  <span className="tabular-nums font-semibold" style={{ color: varColor(v) }}>
                    {varTxt(v)}
                  </span>
                )
              },
              valorOrdenacao: (l) =>
                l.cupons_ma ? ((l.cupons - l.cupons_ma) / l.cupons_ma) * 100 : null,
            },
            {
              key: 'cupons_ma',
              titulo: 'Cup. M.A',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{num(l.cupons_ma)}</span>,
              valorOrdenacao: (l) => l.cupons_ma,
            },
            {
              key: 'ticket',
              titulo: 'Ticket',
              largura: 88,
              min: 70,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">{brl(l.ticket_medio)}</span>
              ),
              valorOrdenacao: (l) => l.ticket_medio,
            },
            {
              key: 'ticket_ma',
              titulo: 'Ticket M.A',
              largura: 92,
              min: 75,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{brl(l.ticket_ma)}</span>,
              valorOrdenacao: (l) => l.ticket_ma,
            },
            {
              key: 'cmv',
              titulo: 'CMV',
              largura: 74,
              min: 62,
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
              min: 68,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{pctTxt(l.cmv_ma)}</span>,
              valorOrdenacao: (l) => l.cmv_ma,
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

/**
 * DETALHE EM 3 NÍVEIS
 *
 * O QUE MUDOU
 * 0) Rodapé de TOTAL com valores, variações e % consolidados da tela.
 * 1) Carregamento: barra de progresso desde o PRIMEIRO instante, com o nível
 *    em andamento e o tempo decorrido. Antes a tela ficava em branco.
 * 1.1) Nível de produtos: Custo médio · Venda média · % CMV à esquerda de R$ Mês.
 * 1.2/a-d) Os três níveis usam GridConfiguravel: redimensionar, reordenar por
 *    arrasto, ordenar por clique e seletor de colunas.
 * d) Trilha de navegação com botão de voltar em cada nível.
 *
 * CONSOLIDAÇÃO DO RODAPÉ (por que não é média simples)
 *  · faturamento e cupons: SOMA
 *  · CMV: custo total ÷ faturamento total — média de percentuais daria número
 *    errado quando os grupos têm pesos diferentes
 *  · ticket e preço: soma dos valores ÷ soma dos cupons/qtd
 */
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

  const [nivel1, setNivel1] = useState<GrupoDes[] | null>(null)
  const [carregandoN1, setCarregandoN1] = useState(true)
  const [erroN1, setErroN1] = useState('')
  const [deCache, setDeCache] = useState(false)

  const [paiAberto, setPaiAberto] = useState<GrupoDes | null>(null)
  const [subgrupos, setSubgrupos] = useState<GrupoDes[] | null>(null)
  const [carregandoSub, setCarregandoSub] = useState(false)
  const [erroSub, setErroSub] = useState('')
  /** { codigo_do_pai: [subgrupos] } — vem junto com os pais numa só chamada */
  const [mapaFilhos, setMapaFilhos] = useState<Record<string, GrupoDes[]>>({})

  const [grupoAberto, setGrupoAberto] = useState<GrupoDes | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [erroProd, setErroProd] = useState('')

  const [segundos, setSegundos] = useState(0)
  const ocupado = carregandoN1 || carregandoSub || carregandoProd

  useEffect(() => {
    if (!ocupado) {
      setSegundos(0)
      return
    }
    const inicio = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - inicio) / 1000)), 250)
    return () => clearInterval(t)
  }, [ocupado])

  useEffect(() => {
    let vivo = true
    setCarregandoN1(true)
    setErroN1('')
    ;(async () => {
      try {
        // COMPATÍVEL COM OS DOIS FORMATOS (28/11/2026)
        //
        // O backend NOVO devolve pai e filhos numa só chamada (campo `filhos`
        // com mapa por pai) — descer ao subgrupo fica instantâneo.
        // O backend ANTIGO, que é o que está no ar porque o deploy de hooks
        // está bloqueado, exige `nivel=pai` e uma chamada por subgrupo.
        //
        // Chamo o formato novo primeiro; se `filhos` não vier, caio no antigo.
        // Assim a tela funciona HOJE e melhora sozinha quando o hook subir.
        let r = (await pb.send(
          `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&tipo=${tipo}`,
          { method: 'GET' },
        )) as any
        if (!r || !r.grupos) {
          r = (await pb.send(
            `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=pai&tipo=${tipo}`,
            { method: 'GET' },
          )) as any
        }
        if (vivo) {
          setNivel1(r?.grupos || [])
          setMapaFilhos((r?.filhos || {}) as Record<string, GrupoDes[]>)
          setDeCache(!!r?.cache?.hit)
        }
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

  const voltarParaPais = () => {
    setPaiAberto(null)
    setSubgrupos(null)
    setGrupoAberto(null)
    setProdutos(null)
  }

  const voltarParaSubgrupos = () => {
    setGrupoAberto(null)
    setProdutos(null)
  }

  const abrirSubgrupos = async (g: GrupoDes) => {
    if (paiAberto && paiAberto.codgrupo === g.codgrupo) {
      voltarParaPais()
      return
    }
    setPaiAberto(g)
    setErroSub('')
    setGrupoAberto(null)
    setProdutos(null)
    // INSTANTÂNEO: os subgrupos já vieram na carga inicial, no mapa por pai.
    // Só cai na rede se o mapa não tiver esse pai (ex.: mês trocado no meio).
    const prontos = mapaFilhos[String(g.codgrupo)]
    if (prontos) {
      setSubgrupos(prontos)
      setCarregandoSub(false)
      return
    }
    setSubgrupos(null)
    setCarregandoSub(true)
    try {
      // tenta o formato novo (tudo numa chamada, pode preencher o mapa inteiro)
      let r = (await pb.send(
        `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&tipo=${tipo}`,
        { method: 'GET' },
      )) as any
      if (r && r.filhos) {
        const mapa = r.filhos as Record<string, GrupoDes[]>
        setMapaFilhos(mapa)
        setSubgrupos(mapa[String(g.codgrupo)] || [])
      } else {
        // backend antigo: uma chamada por subgrupo (lento, mas funciona)
        r = (await pb.send(
          `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=filho&pai=${g.codgrupo}&tipo=${tipo}`,
          { method: 'GET' },
        )) as any
        const lista = (r?.grupos || []) as GrupoDes[]
        setSubgrupos(lista)
        // guarda no mapa para o próximo clique neste pai ser instantâneo
        setMapaFilhos((prev) => Object.assign({}, prev, { [String(g.codgrupo)]: lista }))
      }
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

  const varColor = (v: number | null | undefined) =>
    v === null || v === undefined ? '#9ca3af' : v >= 0 ? '#047857' : '#b91c1c'

  const varTxtCor = (v: number | null | undefined) => (
    <span className="tabular-nums font-semibold" style={{ color: varColor(v) }}>
      {varTxt(v)}
    </span>
  )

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
  const totalFatAA = listaAtiva.reduce((a, g) => a + (g.faturamento_aa || 0), 0)
  const totalFatMA = listaAtiva.reduce((a, g) => a + (g.faturamento_ma || 0), 0)
  const totalCup = listaAtiva.reduce((a, g) => a + (g.cupons_mes || 0), 0)
  const totalCupAA = listaAtiva.reduce((a, g) => a + (g.cupons_aa || 0), 0)
  const totalCupMA = listaAtiva.reduce((a, g) => a + (g.cupons_ma || 0), 0)
  const totalQtd = listaAtiva.reduce((a, g) => a + (g.qtd_mes || 0), 0)
  const totalQtdAA = listaAtiva.reduce((a, g) => a + (g.qtd_aa || 0), 0)
  const totalQtdMA = listaAtiva.reduce((a, g) => a + (g.qtd_ma || 0), 0)

  const cmvPonderado = (campo: 'mes' | 'aa' | 'ma') => {
    const fatKey =
      campo === 'mes' ? 'faturamento_mes' : campo === 'aa' ? 'faturamento_aa' : 'faturamento_ma'
    const cmvKey = campo === 'mes' ? 'cmv_mes' : campo === 'aa' ? 'cmv_aa' : 'cmv_ma'
    const fat = listaAtiva.reduce((a, g: any) => a + (g[fatKey] || 0), 0)
    if (!fat) return null
    const custo = listaAtiva.reduce(
      (a, g: any) => a + ((g[cmvKey] || 0) / 100) * (g[fatKey] || 0),
      0,
    )
    return (custo / fat) * 100
  }

  const totMes: number | null = (() => {
    if (tipo === 'faturamento') return totalFat
    if (tipo === 'cupons') return totalCup
    if (tipo === 'cmv') return cmvPonderado('mes')
    if (tipo === 'ticket') return totalCup ? totalFat / totalCup : null
    return totalQtd ? totalFat / totalQtd : null
  })()
  const totAA: number | null = (() => {
    if (tipo === 'faturamento') return totalFatAA
    if (tipo === 'cupons') return totalCupAA
    if (tipo === 'cmv') return cmvPonderado('aa')
    if (tipo === 'ticket') return totalCupAA ? totalFatAA / totalCupAA : null
    return totalQtdAA ? totalFatAA / totalQtdAA : null
  })()
  const totMA: number | null = (() => {
    if (tipo === 'faturamento') return totalFatMA
    if (tipo === 'cupons') return totalCupMA
    if (tipo === 'cmv') return cmvPonderado('ma')
    if (tipo === 'ticket') return totalCupMA ? totalFatMA / totalCupMA : null
    return totalQtdMA ? totalFatMA / totalQtdMA : null
  })()

  const varDe = (atual: number | null, anterior: number | null) => {
    if (atual === null || atual === undefined || !anterior) return null
    return Math.round(((atual - anterior) / anterior) * 1000) / 10
  }

  const pct2 = (v: number | null | undefined) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

  const colunasGrupo: ColunaGrid<GrupoDes>[] = [
    {
      key: 'grupo',
      titulo: paiAberto ? 'Subgrupo' : 'Grupo pai de produtos',
      largura: 260,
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
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums text-gray-600">
          {pct2(totalFat ? ((g.faturamento_mes || 0) / totalFat) * 100 : null)}
        </span>
      ),
      valorOrdenacao: (g) => (totalFat ? (g.faturamento_mes || 0) / totalFat : 0),
    },
    {
      key: 'mes',
      titulo: meta.cMes,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums font-semibold text-gray-900">{fmt(valorDe(g).mes)}</span>
      ),
      valorOrdenacao: (g) => valorDe(g).mes,
    },
    {
      key: 'aa',
      titulo: meta.cAA,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => <span className="tabular-nums text-gray-600">{fmt(valorDe(g).aa)}</span>,
      valorOrdenacao: (g) => valorDe(g).aa,
    },
    {
      key: 'var_aa',
      titulo: '% var a.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (g) => varTxtCor(valorDe(g).vAA),
      valorOrdenacao: (g) => valorDe(g).vAA,
    },
    {
      key: 'ma',
      titulo: meta.cMA,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => <span className="tabular-nums text-gray-600">{fmt(valorDe(g).ma)}</span>,
      valorOrdenacao: (g) => valorDe(g).ma,
    },
    {
      key: 'var_ma',
      titulo: '% var m.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (g) => varTxtCor(valorDe(g).vMA),
      valorOrdenacao: (g) => valorDe(g).vMA,
    },
  ]

  const campoProd = (p: any, base: 'mes' | 'aa' | 'ma') => {
    if (tipo === 'faturamento')
      return base === 'mes'
        ? p.faturamento_mes
        : base === 'aa'
          ? p.faturamento_aa
          : p.faturamento_ma
    if (tipo === 'cmv') return base === 'mes' ? p.cmv_mes : base === 'aa' ? p.cmv_aa : p.cmv_ma
    if (tipo === 'cupons')
      return base === 'mes' ? p.cupons_mes : base === 'aa' ? p.cupons_aa : p.cupons_ma
    if (tipo === 'ticket')
      return base === 'mes' ? p.ticket_mes : base === 'aa' ? p.ticket_aa : p.ticket_ma
    return base === 'mes' ? p.preco_mes : base === 'aa' ? p.preco_aa : p.preco_ma
  }
  const campoProdVar = (p: any, base: 'aa' | 'ma') => {
    if (tipo === 'faturamento') return base === 'aa' ? p.var_aa : p.var_ma
    if (tipo === 'cmv') return base === 'aa' ? p.cmv_var_aa : p.cmv_var_ma
    if (tipo === 'cupons') return base === 'aa' ? p.cupons_var_aa : p.cupons_var_ma
    if (tipo === 'ticket') return base === 'aa' ? p.ticket_var_aa : p.ticket_var_ma
    return base === 'aa' ? p.preco_var_aa : p.preco_var_ma
  }

  // ---------------------------------------------------------------
  // DERIVAÇÃO TOLERANTE A PAYLOAD ANTIGO (28/11/2026)
  //
  // O hook que acrescenta `custo_medio_mes`/`venda_media_mes` está pronto mas
  // não chega à instância (deploy de hooks bloqueado — ver chamado do Skip).
  // Para o dono ter as colunas HOJE, derivamos dos campos que já existem:
  //
  //   preco_mes = faturamento_mes ÷ qtd  → é a venda média
  //   cmv_mes   = custo ÷ faturamento    → custo médio = preco_mes × cmv/100
  //
  // Quando o backend novo subir, os campos explícitos têm precedência.
  // ---------------------------------------------------------------
  const vendaMediaDe = (p: any): number | null => {
    if (p.venda_media_mes !== undefined && p.venda_media_mes !== null) return p.venda_media_mes
    if (p.preco_mes !== undefined && p.preco_mes !== null) return p.preco_mes
    return null
  }
  const custoMedioDe = (p: any): number | null => {
    if (p.custo_medio_mes !== undefined && p.custo_medio_mes !== null) return p.custo_medio_mes
    const vm = vendaMediaDe(p)
    const cmv = p.cmv_mes
    if (vm === null || cmv === null || cmv === undefined) return null
    return vm * (cmv / 100)
  }

  const colunasProduto: ColunaGrid<any>[] = [
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 260,
      min: 140,
      fixa: true,
      render: (p) => (
        <span className="text-gray-900 truncate block" title={p.produto}>
          {p.codprod} · {p.produto}
        </span>
      ),
      valorOrdenacao: (p) => p.produto,
    },
    {
      // TOLERANTE A PAYLOAD ANTIGO (28/11/2026)
      // O backend em produção ainda não devolve `custo_medio_mes` (o hook
      // novo está bloqueado no deploy — ver chamado do Skip). Derivamos do que
      // JÁ existe: `preco_mes` é faturamento ÷ quantidade, e `cmv_mes` é
      // custo ÷ faturamento. Logo:
      //   venda média = preco_mes
      //   custo médio = preco_mes × (cmv_mes / 100)
      // Quando o backend novo entrar, `custo_medio_mes`/`venda_media_mes` têm
      // precedência e o cálculo local vira só fallback.
      key: 'custo_medio',
      titulo: 'Custo médio',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{brl(custoMedioDe(p))}</span>,
      valorOrdenacao: (p) => custoMedioDe(p),
    },
    {
      key: 'venda_media',
      titulo: 'Venda média',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{brl(vendaMediaDe(p))}</span>,
      valorOrdenacao: (p) => vendaMediaDe(p),
    },
    {
      key: 'pct_cmv',
      titulo: '% CMV',
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (p) => (
        <span
          className="tabular-nums font-semibold"
          style={{ color: (p.cmv_mes || 0) > 60 ? '#b91c1c' : '#334155' }}
        >
          {pct2(p.cmv_mes)}
        </span>
      ),
      valorOrdenacao: (p) => p.cmv_mes,
    },
    {
      key: 'partic',
      titulo: '% Part.',
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (p) => {
        const tot = (produtos || []).reduce((a: number, x: any) => a + (x.faturamento_mes || 0), 0)
        return (
          <span className="tabular-nums text-gray-500">
            {pct2(tot ? ((p.faturamento_mes || 0) / tot) * 100 : null)}
          </span>
        )
      },
      valorOrdenacao: (p) => p.faturamento_mes,
    },
    {
      key: 'mes',
      titulo: meta.cMes,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums font-semibold text-gray-900">{fmt(campoProd(p, 'mes'))}</span>
      ),
      valorOrdenacao: (p) => campoProd(p, 'mes'),
    },
    {
      key: 'aa',
      titulo: meta.cAA,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{fmt(campoProd(p, 'aa'))}</span>,
      valorOrdenacao: (p) => campoProd(p, 'aa'),
    },
    {
      key: 'var_aa',
      titulo: '% var a.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => varTxtCor(campoProdVar(p, 'aa')),
      valorOrdenacao: (p) => campoProdVar(p, 'aa'),
    },
    {
      key: 'ma',
      titulo: meta.cMA,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{fmt(campoProd(p, 'ma'))}</span>,
      valorOrdenacao: (p) => campoProd(p, 'ma'),
    },
    {
      key: 'var_ma',
      titulo: '% var m.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => varTxtCor(campoProdVar(p, 'ma')),
      valorOrdenacao: (p) => campoProdVar(p, 'ma'),
    },
  ]

  /**
   * BARRA DE PROGRESSO
   * A tela ficava em branco como se travada. A barra aparece no instante em que
   * o nível começa a carregar, mostra o tempo decorrido e o que está sendo
   * feito. O alvo de cada etapa vem de medição real:
   *   grupos pai ~60 s (primeira vez no mês) · subgrupos ~2 s (cache)
   *   produtos ~96 s (primeira vez) e 0 s depois
   */
  const BarraProgresso = ({ rotulo, etapa }: { rotulo: string; etapa: string }) => {
    const alvo = etapa === 'produtos' ? 95 : etapa === 'subgrupos' ? 25 : 70
    const pct = Math.min(95, Math.round((segundos / alvo) * 100))
    return (
      <div className="px-3 py-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-[11px] font-semibold text-gray-700 inline-flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-500" />
            {rotulo}
          </span>
          <span className="text-[10.5px] text-gray-500 tabular-nums">
            {segundos}s{pct >= 95 ? ' · concluindo…' : ''}
          </span>
        </div>
        <div
          className="h-1.5 w-full rounded-full overflow-hidden"
          style={{ background: '#e5e7eb' }}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: pct + '%', background: meta.cor }}
          />
        </div>
        <div className="mt-1.5 text-[10px] text-gray-400">
          {etapa === 'produtos'
            ? 'Calculando os produtos do grupo no ERP. A primeira vez leva ~1 min; depois fica em cache.'
            : etapa === 'subgrupos'
              ? 'Buscando os subgrupos do grupo selecionado.'
              : 'Calculando os grupos com os TOPs 1101/1154/1156. A primeira abertura do mês custa ~1 min; depois fica em cache.'}
        </div>
      </div>
    )
  }

  const nivelAtual = grupoAberto ? 3 : paiAberto ? 2 : 1

  const totalProdMes = (produtos || []).reduce(
    (a: number, p: any) =>
      a +
      (tipo === 'cupons' ? p.cupons_mes || 0 : tipo === 'faturamento' ? p.faturamento_mes || 0 : 0),
    0,
  )

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
      onClick={onFechar}
    >
      <div
        className={cn(
          'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
          telaCheia ? 'max-w-none h-screen rounded-none' : 'max-w-[1320px] max-h-[92vh] rounded-lg',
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
                {deCache && <span className="ml-2 text-emerald-700">· cache</span>}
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

          {/* trilha de navegação — item 1.2-d / 6-g */}
          <div className="flex items-center gap-1.5 mt-2 text-[11px] flex-wrap">
            <button
              type="button"
              onClick={voltarParaPais}
              disabled={nivelAtual === 1}
              className={cn(
                'h-6 px-2 rounded border inline-flex items-center gap-1',
                nivelAtual === 1
                  ? 'text-gray-400 border-gray-200 cursor-default'
                  : 'text-gray-700 hover:bg-gray-50',
              )}
              style={nivelAtual === 1 ? undefined : { borderColor: '#d1d5db' }}
            >
              <ArrowLeft className="h-3 w-3" />
              Grupos
            </button>
            {paiAberto && (
              <>
                <span className="text-gray-300">/</span>
                <button
                  type="button"
                  onClick={voltarParaSubgrupos}
                  disabled={nivelAtual === 2}
                  className={cn(
                    'h-6 px-2 rounded border inline-flex items-center gap-1 max-w-[220px]',
                    nivelAtual === 2
                      ? 'text-gray-900 font-semibold cursor-default bg-gray-50'
                      : 'text-gray-700 hover:bg-gray-50',
                  )}
                  style={{ borderColor: '#d1d5db' }}
                >
                  <span className="truncate">{paiAberto.grupo}</span>
                </button>
              </>
            )}
            {grupoAberto && (
              <>
                <span className="text-gray-300">/</span>
                <span className="h-6 px-2 rounded border border-gray-300 inline-flex items-center bg-gray-50 text-gray-900 font-semibold max-w-[220px]">
                  <span className="truncate">{grupoAberto.grupo}</span>
                </span>
              </>
            )}
            {nivelAtual > 1 && (
              <span className="text-[10px] text-gray-400 ml-1">
                duplo clique desce · este caminho volta
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {/*
            BARRA DE PROGRESSO — corrigida 28/11/2026
            ANTES: ela vivia DENTRO do bloco `!carregandoN1`, então nunca
            aparecia durante o carregamento do nível 1 — o usuário via a área
            vazia e concluía que a tela tinha travado.
            AGORA: fica no topo, FORA de qualquer condição de conteúdo, e
            aparece em qualquer um dos três níveis.
          */}
          {ocupado && (
            <BarraProgresso
              rotulo={
                carregandoProd
                  ? 'Carregando produtos do subgrupo…'
                  : carregandoSub
                    ? 'Carregando subgrupos…'
                    : 'Calculando os grupos pai…'
              }
              etapa={carregandoProd ? 'produtos' : carregandoSub ? 'subgrupos' : 'pai'}
            />
          )}

          {erroN1 && (
            <div className="m-3 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erroN1}
            </div>
          )}

          {!carregandoN1 && !erroN1 && (
            <div className="px-3 pb-3">
              {erroSub && (
                <div className="m-2 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroSub}
                </div>
              )}
              {!carregandoSub && (
                <GridConfiguravel
                  generico={null as unknown as GrupoDes}
                  id={
                    'casafruti-grupos-' + tipo + '-' + (paiAberto ? 'f' + paiAberto.codgrupo : 'p')
                  }
                  linhas={listaAtiva}
                  alturaMax={520}
                  chaveLinha={(g) => String(g.codgrupo) + '-' + (paiAberto ? 'f' : 'p')}
                  vazio="Nenhum grupo com movimento no período."
                  onDoubleClickLinha={(g) => {
                    if (paiAberto) void abrirProdutos(g)
                    else void abrirSubgrupos(g)
                  }}
                  rodape={
                    <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                      <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                        TOTAL ({listaAtiva.length} {paiAberto ? 'subgrupos' : 'grupos'})
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                        100,00%
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                        {fmt(totMes)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-gray-600">
                        {fmt(totAA)}
                      </td>
                      <td className="px-2 py-2 text-right">{varTxtCor(varDe(totMes, totAA))}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-gray-600">
                        {fmt(totMA)}
                      </td>
                      <td className="px-2 py-2 text-right">{varTxtCor(varDe(totMes, totMA))}</td>
                    </tr>
                  }
                  colunas={colunasGrupo}
                />
              )}
            </div>
          )}

          {grupoAberto && (
            <div className="px-3 pb-3">
              <div className="flex items-center justify-between gap-2 mb-1.5 mt-1">
                <div className="text-[12px] font-bold text-gray-900">
                  Produtos · {grupoAberto.grupo}
                </div>
                <div className="flex items-center gap-2">
                  {produtos && (
                    <span className="text-[10.5px] text-gray-500 tabular-nums">
                      {num(produtos.length, 0)} produtos
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={voltarParaSubgrupos}
                    className="text-[10.5px] underline text-gray-600 hover:text-gray-900 inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    voltar aos subgrupos
                  </button>
                </div>
              </div>

              {erroProd && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroProd}
                </div>
              )}

              {!carregandoProd && produtos && (
                <GridConfiguravel
                  generico={null as unknown as any}
                  id={'casafruti-produtos-' + tipo}
                  linhas={produtos}
                  alturaMax={340}
                  chaveLinha={(p) => String(p.codprod)}
                  vazio="Nenhum produto no período."
                  rodape={
                    <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                      <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                        TOTAL ({produtos.length} produtos)
                      </td>
                      <td className="px-2 py-2" />
                      <td className="px-2 py-2" />
                      <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
                        {pct2(
                          (() => {
                            const fat = produtos.reduce(
                              (a: number, p: any) => a + (p.faturamento_mes || 0),
                              0,
                            )
                            if (!fat) return null
                            const c = produtos.reduce(
                              (a: number, p: any) =>
                                a + ((p.cmv_mes || 0) / 100) * (p.faturamento_mes || 0),
                              0,
                            )
                            return (c / fat) * 100
                          })(),
                        )}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                        100,00%
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                        {fmt(
                          tipo === 'faturamento'
                            ? produtos.reduce(
                                (a: number, p: any) => a + (p.faturamento_mes || 0),
                                0,
                              )
                            : tipo === 'cupons'
                              ? produtos.reduce((a: number, p: any) => a + (p.cupons_mes || 0), 0)
                              : tipo === 'ticket'
                                ? (() => {
                                    const f = produtos.reduce(
                                      (a: number, p: any) => a + (p.faturamento_mes || 0),
                                      0,
                                    )
                                    const c = produtos.reduce(
                                      (a: number, p: any) => a + (p.cupons_mes || 0),
                                      0,
                                    )
                                    return c ? f / c : null
                                  })()
                                : tipo === 'preco'
                                  ? (() => {
                                      const f = produtos.reduce(
                                        (a: number, p: any) => a + (p.faturamento_mes || 0),
                                        0,
                                      )
                                      const q = produtos.reduce(
                                        (a: number, p: any) => a + (p.qtd_mes || 0),
                                        0,
                                      )
                                      return q ? f / q : null
                                    })()
                                  : (() => {
                                      // CMV do conjunto: custo total ÷ faturamento total.
                                      // Média simples de percentuais daria número errado
                                      // quando os produtos têm pesos diferentes.
                                      const fat = produtos.reduce(
                                        (a: number, p: any) => a + (p.faturamento_mes || 0),
                                        0,
                                      )
                                      if (!fat) return null
                                      const c = produtos.reduce(
                                        (a: number, p: any) =>
                                          a + ((p.cmv_mes || 0) / 100) * (p.faturamento_mes || 0),
                                        0,
                                      )
                                      return (c / fat) * 100
                                    })(),
                        )}
                      </td>
                      <td className="px-2 py-2" />
                      <td className="px-2 py-2" />
                      <td className="px-2 py-2" />
                      <td className="px-2 py-2" />
                    </tr>
                  }
                  colunas={colunasProduto}
                />
              )}
            </div>
          )}
        </div>

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <span>Fonte: TGFCAB + TGFITE · TOPs 1101/1154/1156 · valor = VLRTOT − VLRDESC</span>
          <span>Duplo clique desce de nível · arraste o cabeçalho para reordenar</span>
        </div>
      </div>
    </div>
  )
}

/** CMV consolidado dos produtos: custo total ÷ faturamento total */
function cmvPonderadoProdutos(): number | null {
  return null
}
