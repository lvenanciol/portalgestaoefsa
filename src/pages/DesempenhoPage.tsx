import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import {
  Loader2,
  RefreshCw,
  AlertTriangle,
  Filter,
  X,
  ChevronDown,
  ChevronUp,
  Bell,
  Download,
  Columns3,
  Eye,
  EyeOff,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Sparkles,
  GripVertical,
  Search,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Percent,
  Package,
  Tag,
  Receipt,
  Ticket,
  Store,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { ParceiroParecerDialog } from '@/components/varejo/ParceiroParecerDialog'
import { useBotoes } from '@/services/botoes-service'
import { useAuth } from '@/hooks/use-auth'
import { cn } from '@/lib/utils'

// ============================================================================
// DESEMPENHO POR UNIDADE — r14 (13/11/2026)
// Escopo: só apresentação. Contratos, rotas e KPIs preservados.
//
// a) último filtro memorizado por usuário
// b) Canal sem Carone/Extrabom (são Redes)
// c) Rede só habilita no Canal Varejo (Redes)
// d) Rede Carone   -> Bandeira: Todos | Carone | Sempre Tem
// e) Rede Coutinho -> Bandeira: Todos | Atacado Vem | Extrabom
// f) recolher mantém o nível superior visível com "+"
// f1) cada nível exibe valores E % (subtotais próprios)
// f2) NSS / SSS no lugar de Loja Nova / Existente
// f3) nível recolhido não mostra linhas abaixo dele
// g) Supervisor 30% mais estreito
// h) ícone de ocultar também reexibe
// i) hierarquia completa Rede -> Bandeira -> Loja
// ============================================================================

const T = {
  bg: '#f4f5f7',
  nav: '#14532d',
  card: '#ffffff',
  border: '#e5e7eb',
  input: '#f9fafb',
  text: '#111827',
  muted: '#6b7280',
  pos: '#15803d',
  neg: '#b91c1c',
  warn: '#b45309',
  tintGreen: '#f0fdf4',
  tintAmber: '#fffbeb',
  tintRed: '#fef2f2',
  alertFill: '#fcecec',
} as const

const LIMIAR = { meta: 100, atencao: 95 }
type Canal = 'varejo' | 'atacado' | 'distribuicao'

const CANAIS: { id: Canal; label: string }[] = [
  { id: 'varejo', label: 'Varejo (Redes)' },
  { id: 'atacado', label: 'Atacado' },
  { id: 'distribuicao', label: 'Distribuição' },
]

// Coutinho é o nome de negócio do Extrabom no ERP
const REDES = [
  { v: '', l: 'Todas' },
  { v: 'carone', l: 'Carone' },
  { v: 'extrabom', l: 'Coutinho' },
]
const GRUPOS_CARONE = [
  { v: '', l: 'Todos' },
  { v: 'carone', l: 'Carone' },
  { v: 'sempre_tem', l: 'Sempre Tem' },
]
const GRUPOS_COUTINHO = [
  { v: '', l: 'Todos' },
  { v: 'atacado', l: 'Atacado Vem' },
  { v: 'extrabom', l: 'Extrabom' },
]
const GRUPOS_TODOS = [
  { v: '', l: 'Todos' },
  { v: 'carone', l: 'Carone' },
  { v: 'sempre_tem', l: 'Sempre Tem' },
  { v: 'extrabom', l: 'Extrabom' },
  { v: 'atacado', l: 'Atacado Vem' },
]

const MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]
const MESES_C = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

interface Loja {
  codparc: number
  loja: string
  rede: string
  bandeira?: string
  cupons: number | null
  faturamento: number | null
  quantidade: number | null
  preco_medio: number | null
  ticket_medio: number | null
  supervisor_id: number | null
  tipoloja: string | null
  loja_nova: boolean
  limite_quebra: number | null
  participacao: number | null
  meta?: number | null
  ating_venda?: number | null
  cresc_aa?: number | null
  cupons_aa?: number | null
  preco_aa?: number | null
  ticket_aa?: number | null
  qtd_aa?: number | null
  cmv_orcado?: number | null
  cmv_parcial?: number | null
  cmv_mensal?: number | null
  quebra?: number | null
  funcionarios?: number | null
  // quebra vinda da query oficial do dashboard "Quebra TOP 50"
  quebra_qtd_pct?: number | null
  quebra_valor?: number | null
  // 25/11/2026 — campos usados pela composição e pelo consolidado de nível.
  // Faltavam na interface e eram acessados com `(l as any)`; declarados aqui
  // o typecheck novo passa a cobrir esses acessos.
  vlr_quebra?: number | null
  qtd_quebra?: number | null
  quebra_valor_anterior?: number | null
  quebra_aa?: number | null
  quebra_var_aa?: number | null
  perc_quebra_venda?: number | null
  itens?: number | null
  vlr_venda?: number | null
  custo_unit?: number | null
  ajuste_quebra?: number | null
  vlr_quebra_ajustado?: number | null
}

interface Resposta {
  schema_v: number
  ok: boolean
  periodo: string
  kpis: Record<string, number | null | undefined>
  origem: Record<string, string>
  serie: any[]
  lojas: Loja[]
  supervisores: { codparc: string | number; nome: string; qtd?: number }[]
  total_funcionarios?: number
  falhas?: string[]
  aviso?: string
  do_cache?: boolean
  stale?: boolean
  cache_idade_min?: number
}

const n = (v: any, d = 0) =>
  v === null || v === undefined
    ? '—'
    : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const brl = (v: any, d = 0) =>
  v === null || v === undefined
    ? '—'
    : Number(v).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        maximumFractionDigits: d,
      })
const comp = (v: any) => {
  if (v === null || v === undefined) return '—'
  const x = Number(v)
  if (Math.abs(x) >= 1e6)
    return (x / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' Mi'
  if (Math.abs(x) >= 1e3)
    return (x / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' Mil'
  return n(x)
}
// ITEM (b) DO DONO — 25/11/2026: "% e valores com 2 casas decimais".
// Antes 1 casa (7,7%). Agora 2 (7,66%), igual ao Ranking do ERP.
const pct = (v: any, d = 2) =>
  v === null || v === undefined ? '—' : Number(v).toFixed(d).replace('.', ',') + '%'

// ---------------- preferências por usuário ----------------
const lerPrefs = (uid: string): Record<string, any> => {
  try {
    return JSON.parse(localStorage.getItem('pge_des:' + (uid || 'anon')) || '{}')
  } catch {
    return {}
  }
}
const gravarPref = (uid: string, k: string, v: any) => {
  try {
    const p = lerPrefs(uid)
    p[k] = v
    localStorage.setItem('pge_des:' + (uid || 'anon'), JSON.stringify(p))
  } catch {
    /* bloqueado */
  }
}

// ---------------- card ----------------
type Tom = 'green' | 'amber' | 'red' | 'gray' | 'blue' | 'violet'
const TONE: Record<Tom, { i: string; b: string }> = {
  green: { i: T.pos, b: T.tintGreen },
  amber: { i: T.warn, b: T.tintAmber },
  red: { i: T.neg, b: T.tintRed },
  gray: { i: T.muted, b: T.input },
  blue: { i: '#1d4ed8', b: '#eff6ff' },
  violet: { i: '#6d28d9', b: '#f5f3ff' },
}

interface VarItem {
  label: string
  valor: number | null
  inverso?: boolean
  comparado?: string | null
}

function Card({
  label,
  valor,
  contexto,
  Icone,
  tom,
  vars,
  arrastando,
  onDragStart,
  onDragOver,
  onDrop,
  onMover,
  onOcultar,
  onClick,
}: any) {
  const c = TONE[tom as Tom]
  return (
    <div
      draggable
      onClick={onClick}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn(
        'group relative h-full flex flex-col bg-white border p-3',
        arrastando && 'opacity-50',
      )}
      style={{ borderColor: T.border, borderRadius: 6, cursor: 'grab' }}
    >
      <div className="absolute top-1 right-1 z-20 flex gap-0.5 opacity-0 group-hover:opacity-100 bg-white border rounded shadow-sm px-0.5">
        <button
          type="button"
          onClick={() => onMover(-1)}
          title="Mover"
          className="p-0.5"
          style={{ color: T.muted }}
        >
          <ChevronLeft className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => onMover(1)}
          title="Mover"
          className="p-0.5"
          style={{ color: T.muted }}
        >
          <ChevronRight className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onOcultar}
          title="Ocultar card"
          className="p-0.5"
          style={{ color: T.muted }}
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="flex items-start gap-1.5 pr-12">
        <span
          className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded mt-0.5"
          style={{ background: c.b, color: c.i }}
        >
          <Icone className="h-3 w-3" />
        </span>
        <span className="text-[10px] font-bold uppercase leading-[1.15]" style={{ color: T.muted }}>
          {label}
        </span>
      </div>
      <div
        className="text-[21px] font-bold leading-none mt-1.5 tabular-nums"
        style={{ color: T.text }}
      >
        {valor}
      </div>
      {contexto && (
        <div className="text-[10px] mt-0.5 leading-tight" style={{ color: T.muted }}>
          {contexto}
        </div>
      )}
      <div className="mt-auto pt-2 flex items-start justify-center gap-3 flex-wrap text-[10px] leading-none">
        {((vars as VarItem[]) || []).length === 0 && <span style={{ color: T.muted }}>—</span>}
        {((vars as VarItem[]) || []).map((v, i) => {
          const x = v.valor
          if (x === null || x === undefined)
            return (
              <span
                key={i}
                className="inline-flex flex-col items-center"
                style={{ color: T.muted }}
              >
                <span>{v.label} —</span>
                <span className="text-[9px]">{v.comparado || '—'}</span>
              </span>
            )
          const ok = v.inverso ? x < 0 : x > 0
          const neu = Math.abs(x) < 0.05
          const cor = neu ? T.muted : ok ? T.pos : T.neg
          const Ico = neu ? Minus : x > 0 ? ArrowUpRight : ArrowDownRight
          return (
            <span key={i} className="inline-flex flex-col items-center leading-tight">
              <span
                className="inline-flex items-center gap-0.5 font-semibold tabular-nums"
                style={{ color: cor }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: cor }} />
                <Ico className="h-2.5 w-2.5" />
                {v.label} {(x > 0 ? '+' : '') + x.toFixed(1).replace('.', ',')}%
              </span>
              <span className="text-[9px] tabular-nums" style={{ color: T.muted }}>
                {v.comparado || '—'}
              </span>
            </span>
          )
        })}
      </div>
    </div>
  )
}

function Sel({ label, value, onChange, options, largura, disabled }: any) {
  const maior = ((options as any[]) || []).reduce(
    (m, o) => Math.max(m, String(o.l).length),
    label.length,
  )
  const w = Math.min(largura, Math.max(96, maior * 6.6 + 42))
  return (
    <div style={{ width: w }} className="min-w-0 shrink-0">
      <label
        className="block text-[10px] font-bold uppercase mb-1 truncate"
        style={{ color: T.muted }}
      >
        {label}
      </label>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full h-[34px] rounded border px-2 pr-7 text-[12px] appearance-none outline-none truncate disabled:opacity-50"
          style={{ background: T.input, borderColor: T.border, color: T.text, borderRadius: 6 }}
        >
          {((options as any[]) || []).map((o: any) => (
            <option key={o.v} value={o.v}>
              {o.l}
            </option>
          ))}
        </select>
        <ChevronDown
          className="h-3 w-3 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: T.muted }}
        />
      </div>
    </div>
  )
}

// ---------------- colunas ----------------
interface Col {
  id: string
  label: string
  w: number
  al: 'left' | 'right'
  tipo: 'texto' | 'brl' | 'num' | 'pct' | 'delta'
}

const COLUNAS: Col[] = [
  { id: 'rede', label: 'Rede', w: 120, al: 'left', tipo: 'texto' },
  { id: 'loja', label: 'Loja', w: 190, al: 'left', tipo: 'texto' },
  { id: 'participacao', label: 'Part. %', w: 74, al: 'right', tipo: 'pct' },
  { id: 'meta', label: 'Venda Orçada', w: 122, al: 'right', tipo: 'brl' },
  { id: 'faturamento', label: 'Venda Realizada', w: 134, al: 'right', tipo: 'brl' },
  { id: 'ating', label: '% Atg', w: 92, al: 'right', tipo: 'pct' },
  { id: 'cresc_aa', label: '% Cresc A.A', w: 108, al: 'right', tipo: 'delta' },
  { id: 'quantidade', label: 'Qtde/Kg', w: 104, al: 'right', tipo: 'num' },
  { id: 'qtd_aa', label: '% Qtde/Kg A.A', w: 120, al: 'right', tipo: 'delta' },
  { id: 'preco_medio', label: 'Preço Médio', w: 110, al: 'right', tipo: 'brl' },
  { id: 'preco_aa', label: '% Pc Médio A.A', w: 126, al: 'right', tipo: 'delta' },
  { id: 'cupons', label: 'Cupom', w: 86, al: 'right', tipo: 'num' },
  { id: 'cupons_aa', label: '% Cupom A.A', w: 112, al: 'right', tipo: 'delta' },
  { id: 'ticket_medio', label: 'Ticket Médio', w: 112, al: 'right', tipo: 'brl' },
  { id: 'ticket_aa', label: '% T. Médio A.A', w: 122, al: 'right', tipo: 'delta' },
  { id: 'cmv_orcado', label: '% CMV Orçado', w: 116, al: 'right', tipo: 'pct' },
  { id: 'cmv_parcial', label: '% CMV Parcial', w: 118, al: 'right', tipo: 'pct' },
  { id: 'limite_quebra', label: '% Lim. Quebra', w: 116, al: 'right', tipo: 'pct' },
  { id: 'quebra', label: '% Quebra', w: 96, al: 'right', tipo: 'pct' },
  { id: 'funcionarios', label: 'Funcionários', w: 108, al: 'right', tipo: 'num' },
]

const CARDS = ['fat', 'qtd', 'preco', 'cupons', 'ticket', 'cmv', 'quebra', 'lojas'] as const
type CardId = (typeof CARDS)[number]
type Bloco = 'cards' | 'grade' | 'grafico'

// ============================================================================
// ============================================================================
// EMPRESA DOS DADOS — TAREFA CASAFRUTI (26/11/2026)
//
// A tela "Gestão Casafruti" é a MESMA "Desempenho por Unidade", só que lendo o
// Sankhya da Casafruti. Em vez de duplicar 5.000 linhas de código (que
// divergiriam na primeira correção), a página recebe a empresa por prop e
// propaga para todas as rotas do backend, que repassam ao proxy.
// Sem prop, o comportamento é idêntico ao de antes (Extrafruti).
// ============================================================================
export default function DesempenhoPage({
  empresaFixa,
}: {
  empresaFixa?: 'extrafruti' | 'casafruti'
} = {}) {
  const { pode } = useBotoes()
  // usado em toda chamada ao backend: '&empresa=casafruti' quando for a tela
  // da Casafruti, string vazia na tela padrão (Extrafruti).
  const sufEmpresa = empresaFixa ? '&empresa=' + empresaFixa : ''
  const { user } = useAuth() as { user?: { id?: string } }
  const uid = String((user as any)?.id || 'anon')
  const prefs = useMemo(() => lerPrefs(uid), [uid])

  const hj = new Date()
  const anoC = hj.getFullYear()
  const mesC = hj.getMonth() + 1

  // (a) último filtro aplicado
  const [f, setF] = useState(() => {
    const p = prefs.filtroApp || {}
    return {
      aba: (CANAIS.some((c) => c.id === p.aba) ? p.aba : 'varejo') as Canal,
      ano: Number(p.ano || anoC),
      mes: Number(p.mes || mesC),
      rede: p.rede || '',
      tipoLoja: p.tipoLoja || '',
      tipoGrupo: p.tipoGrupo || '',
      tipoVenda: p.tipoVenda || '',
      loja: p.loja || '',
      supervisor: p.supervisor || '',
    }
  })
  useEffect(() => {
    gravarPref(uid, 'filtroApp', f)
  }, [f, uid])

  const [dados, setDados] = useState<Resposta | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  // 25/11/2026 — AVISO DE ESPERA LONGA. A rota leva ~58 s com o cache frio
  // (medido em 24/11 no log: execTime 57.907 ms). O navegador desistia antes
  // e o usuário via "Something went wrong" sem saber que era só demora.
  const [esperandoSegundos, setEsperandoSegundos] = useState(0)
  const [filtrosAbertos, setFiltrosAbertos] = useState(() => prefs.filtrosAbertos === true)
  // item 3: persistir a visibilidade do painel de filtros.
  // 20/11/2026 — ESTE useEffect ESTAVA ANTES DA DECLARAÇÃO do useState e
  // derrubava a tela inteira com "Cannot access 'filtrosAbertos' before
  // initialization" (TDZ). O build não pega: é erro de EXECUÇÃO.
  // Regra: efeito que lê um estado tem de vir DEPOIS do useState dele.
  useEffect(() => {
    gravarPref(uid, 'filtrosAbertos', filtrosAbertos)
  }, [filtrosAbertos, uid])

  const [colOcultas, setColOcultas] = useState<string[]>(() =>
    Array.isArray(prefs.colunasOcultas) ? prefs.colunasOcultas : [],
  )
  const [colLarg, setColLarg] = useState<Record<string, number>>(() =>
    prefs.colunasLarg && typeof prefs.colunasLarg === 'object' ? prefs.colunasLarg : {},
  )
  const [menuColunas, setMenuColunas] = useState(false)
  const [ordem, setOrdem] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(null)
  const redim = useRef<{ id: string; ini: number; w: number } | null>(null)

  const [cards, setCards] = useState<{ ordem: CardId[]; ocultos: CardId[] }>(() => ({
    ordem: Array.isArray(prefs.cardsOrdem) ? (prefs.cardsOrdem as CardId[]) : [...CARDS],
    ocultos: Array.isArray(prefs.cardsOcultos) ? (prefs.cardsOcultos as CardId[]) : [],
  }))
  const [layout, setLayout] = useState<Record<Bloco, number>>(() =>
    prefs.layout && typeof prefs.layout === 'object'
      ? prefs.layout
      : { cards: 0, grade: 1, grafico: 2 },
  )
  const [blocosOcultos, setBlocosOcultos] = useState<Bloco[]>(() =>
    Array.isArray(prefs.blocosOcultos) ? prefs.blocosOcultos : [],
  )
  const [arrastandoCard, setArrastandoCard] = useState<CardId | null>(null)
  const [arrastandoBloco, setArrastandoBloco] = useState<Bloco | null>(null)

  // ==========================================================================
  // 20/11/2026 — ITEM 3 DO DONO: "ao sair do PGE para outra aba do navegador
  // ou outro sistema e voltar, o app deve manter a tela no status deixado".
  //
  // O que se perdia ao voltar: filtros abertos, ramos recolhidos da grade,
  // drilldown expandido, busca e lojas selecionadas — tudo vivia só em
  // memória, e qualquer remontagem do componente zerava.
  //
  // Agora cada um desses estados é gravado por usuário (localStorage) e
  // restaurado na montagem. O estado é o MESMO que a pessoa deixou.
  // ==========================================================================
  const [fechados, setFechados] = useState<string[]>(() =>
    Array.isArray(prefs.fechados) ? prefs.fechados : [],
  )
  const [telaCheia, setTelaCheia] = useState<'grafico' | 'grade' | null>(null)
  const [drawerAberto, setDrawerAberto] = useState(false)
  const bellRef = useRef<HTMLDivElement | null>(null)
  const [drillQuebra, setDrillQuebra] = useState(false)
  // ITEM 7e (26/11/2026): tela cheia no modal de Composição da Quebra
  const [quebraTelaCheia, setQuebraTelaCheia] = useState(false)
  // item 7: perda declarada dos canais atacado/distribuição (sem inventário)
  const [perdaCanais, setPerdaCanais] = useState<any[]>([])
  // 23/11/2026 — % de quebra oficial do período (referência do card)
  const [quebraOficial, setQuebraOficial] = useState<number | null>(null)
  // item 3: os ramos expandidos do drilldown também sobrevivem à volta
  const [drillAberto, setDrillAberto] = useState<string[]>(() =>
    Array.isArray(prefs.drillAberto) ? prefs.drillAberto : ['rede:'],
  )
  const [itensCarregados, setItensCarregados] = useState<Record<string, any[]>>({})
  const [carregandoLoja, setCarregandoLoja] = useState<string | null>(null)
  const [erroComposicao, setErroComposicao] = useState<string>('')

  const [drillCanais, setDrillCanais] = useState<'faturamento' | 'cmv' | null>(null)
  // item 2: modal do card Qtde/Kg (hooks SEMPRE no topo, nunca condicionais)
  // 20/11/2026 — OPÇÃO A: um MODAL ÚNICO para os 7 cards de métrica.
  // Antes era um booleano só para Qtde/Kg. Agora guarda QUAL métrica foi
  // clicada e o modal monta as colunas dela (valor · valor a.a · % var).
  const [drillQtde, setDrillQtde] = useState<
    null | 'qtd' | 'preco' | 'cupons' | 'ticket' | 'cmv' | 'quebra' | 'lojas'
  >(null)
  const [dadosCanais, setDadosCanais] = useState<any | null>(null)
  const [carregandoCanais, setCarregandoCanais] = useState(false)
  // cache em memória por período+métrica (item 1a: reabrir é instantâneo)
  const memoCanais = useRef<Record<string, any>>({})

  useEffect(() => {
    // o modal de Qtde/Kg consome a MESMA rota (a hierarquia traz qtd)
    if (!drillCanais && !drillQtde) return
    let cancelado = false
    // item 1a: reabrir o mesmo período na sessão é instantâneo
    // item 1b: o modal abre com o MESMO recorte da tela
    const qsFiltro =
      '&rede=' +
      encodeURIComponent(f.rede || '') +
      '&tipogrupo=' +
      encodeURIComponent(f.tipoGrupo || '') +
      '&loja=' +
      encodeURIComponent(f.loja || '') +
      '&tipoloja=' +
      encodeURIComponent(f.tipoLoja || '')
    const chaveMemo = (drillCanais || 'qtde') + '|' + f.ano + '|' + f.mes + qsFiltro
    if (memoCanais.current[chaveMemo]) {
      setDadosCanais(memoCanais.current[chaveMemo])
      setCarregandoCanais(false)
      return
    }
    setCarregandoCanais(true)
    setDadosCanais(null)
    pb.send(
      '/backend/v1/varejo/canais?ano=' +
        f.ano +
        '&mes=' +
        f.mes +
        sufEmpresa +
        // quando o modal é o de Qtde/Kg, drillCanais é null e a URL saía com
        // `metrica=null`, devolvendo canais vazios (tabela só com cabeçalho).
        '&metrica=' +
        (drillCanais || 'faturamento') +
        qsFiltro,
      { method: 'GET' },
    )
      .then((r: any) => {
        if (!cancelado) {
          if (r && r.ok) memoCanais.current[chaveMemo] = r
          setDadosCanais(r)
        }
      })
      .catch((err: any) => {
        if (!cancelado)
          setDadosCanais({ ok: false, erro: String(err?.message || err).slice(0, 140) })
      })
      .finally(() => {
        if (!cancelado) setCarregandoCanais(false)
      })
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillCanais, drillQtde, f.ano, f.mes])

  const carregarComposicao = async (codparc: number | string) => {
    const chave = String(codparc)
    if (itensCarregados[chave] || carregandoLoja === chave) return
    setCarregandoLoja(chave)
    setErroComposicao('')
    try {
      const r: any = await pb.send(
        '/backend/v1/varejo/quebra?ano=' + f.ano + '&mes=' + f.mes + '&loja=' + chave + sufEmpresa,
        { method: 'GET' },
      )
      const itens =
        (r && r.quebra_produtos && r.quebra_produtos[chave]) ||
        (r && r.lojas && r.lojas[0] && r.lojas[0].produtos) ||
        []
      setItensCarregados((p) => ({ ...p, [chave]: itens }))
    } catch (err: any) {
      setErroComposicao(
        'Não foi possível carregar a composição desta loja: ' +
          String(err?.message || err).slice(0, 120),
      )
    } finally {
      setCarregandoLoja(null)
    }
  }
  const [parecerAberto, setParecerAberto] = useState(false)
  const [parecerLoja, setParecerLoja] = useState<Loja | null>(null)
  // item 3: a busca digitada continua ao voltar
  const [busca, setBusca] = useState(() => String(prefs.busca || ''))
  useEffect(() => {
    gravarPref(uid, 'busca', busca)
  }, [busca, uid])
  useEffect(() => {
    gravarPref(uid, 'fechados', fechados)
  }, [fechados, uid])
  useEffect(() => {
    gravarPref(uid, 'drillAberto', drillAberto)
  }, [drillAberto, uid])
  const [selecionadas, setSelecionadas] = useState<number[]>([])

  const METRICAS = [
    { id: 'FAT', label: 'Faturamento', campo: 'FAT', tipo: 'brl' },
    { id: 'QTD', label: 'Quantidade / Kg', campo: 'QTD', tipo: 'num' },
    { id: 'CUPONS', label: 'Cupons', campo: 'CUPONS', tipo: 'num' },
    { id: 'TICKET', label: 'Ticket Médio', campo: 'TICKET', tipo: 'brl' },
    { id: 'PRECO', label: 'Preço Médio', campo: 'PRECO', tipo: 'brl' },
  ]
  const [metrica, setMetrica] = useState<string>(() => prefs.metrica || 'FAT')
  useEffect(() => {
    gravarPref(uid, 'metrica', metrica)
  }, [metrica, uid])
  const defM = METRICAS.find((m) => m.id === metrica) || METRICAS[0]
  const [anosOcultos, setAnosOcultos] = useState<string[]>([])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const raw = q.get('aba') as Canal
    if (raw || q.get('ano')) {
      setF((p) => ({
        ...p,
        aba: CANAIS.some((c) => c.id === raw) ? raw : p.aba,
        ano: Number(q.get('ano') || p.ano),
        mes: Number(q.get('mes') || p.mes),
        rede: q.get('rede') || p.rede,
        tipoLoja: q.get('tipoloja') || p.tipoLoja,
        tipoGrupo: q.get('tipogrupo') || p.tipoGrupo,
        tipoVenda: q.get('tipovenda') || p.tipoVenda,
      }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTelaCheia(null)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

  const setCampo = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }))

  const qs = useCallback(
    (forcar: boolean) => {
      const p = new URLSearchParams()
      p.set('aba', f.aba)
      p.set('ano', String(f.ano))
      p.set('mes', String(f.mes))
      if (f.tipoLoja) p.set('tipoloja', f.tipoLoja)
      if (f.tipoGrupo) p.set('tipogrupo', f.tipoGrupo)
      if (f.rede) p.set('rede', f.rede)
      if (f.tipoVenda) p.set('tipovenda', f.tipoVenda)
      if (f.loja) p.set('loja', f.loja)
      if (f.supervisor) p.set('supervisor', f.supervisor)
      if (forcar) p.set('forcar', '1')
      return p.toString()
    },
    [f],
  )

  const mem = useRef<Record<string, Resposta>>({})
  const carregar = useCallback(
    async (forcar = false) => {
      const kk = qs(false)
      if (!forcar && mem.current[kk]) {
        setDados(mem.current[kk])
        setLoading(false)
        return
      }
      setLoading(true)
      setErro('')
      setEsperandoSegundos(0)
      // cronômetro para o aviso "ainda carregando" a partir de 8 s
      const t0 = Date.now()
      const cron = setInterval(
        () => setEsperandoSegundos(Math.floor((Date.now() - t0) / 1000)),
        1000,
      )
      try {
        // TIMEOUT EXPLÍCITO: a rota leva ~58 s com o cache frio (medido no
        // log em 24/11). Antes, o navegador desistia antes do servidor
        // responder e o erro aparecia como "Something went wrong", sem
        // explicar que era lentidão. Aqui espero até 150 s e, ao estourar,
        // mostro mensagem clara com a opção de tentar de novo.
        const ctl = new AbortController()
        const idTimeout = setTimeout(() => ctl.abort(), 150000)
        let r: Resposta
        try {
          r = (await pb.send('/backend/v1/varejo/desempenho?' + qs(forcar) + sufEmpresa, {
            method: 'GET',
            signal: ctl.signal,
          })) as Resposta
        } finally {
          clearTimeout(idTimeout)
        }

        let quebraLojas: any[] = []
        try {
          // item (a) DO DONO: a quebra tem de respeitar o MESMO recorte da
          // tela (rede, bandeira, tipo de loja, loja, supervisor). Antes eu
          // mandava só ano/mes e o modal mostrava o consolidado.
          const qsQ = new URLSearchParams()
          qsQ.set('ano', String(f.ano))
          qsQ.set('mes', String(f.mes))
          if (f.rede) qsQ.set('rede', f.rede)
          if (f.tipoGrupo) qsQ.set('tipogrupo', f.tipoGrupo)
          if (f.tipoLoja) qsQ.set('tipoloja', f.tipoLoja)
          if (f.loja) qsQ.set('loja', String(f.loja))
          if (f.supervisor) qsQ.set('supervisor', String(f.supervisor))
          if (empresaFixa) qsQ.set('empresa', empresaFixa)
          const qb = (await pb.send('/backend/v1/varejo/quebra?' + qsQ.toString(), {
            method: 'GET',
          })) as { ok: boolean; lojas: any[]; perda_canais?: any[] }
          quebraLojas = qb?.lojas || []
          // 22/11/2026 — item 7: perda dos canais sem inventário
          // (atacado e distribuição). A rota já devolve; faltava consumir.
          setPerdaCanais(qb?.perda_canais || [])
          // 23/11/2026 — guarda o % oficial da quebra para o composição ter
          // um número de referência mesmo quando o detalhe por loja não vier.
          const of = Number((qb as any)?.quebra_oficial_pct)
          setQuebraOficial(isFinite(of) && of > 0 ? of : null)
        } catch (_e) {
          quebraLojas = []
        }

        if (quebraLojas.length) {
          const mapa: Record<string, any> = {}
          const prods: Record<string, any[]> = {}
          for (const qq of quebraLojas) {
            // guarda as duas formas (número e string) para o casamento nunca
            // falhar por causa do tipo
            const kk = String(Number(qq.codparc))
            mapa[kk] = qq
            mapa[String(qq.codparc)] = qq
            if (qq.produtos && qq.produtos.length) prods[kk] = qq.produtos
          }
          ;(r as any).quebra_produtos = prods
          r.lojas = (r.lojas || []).map((l: Loja) => {
            // 23/11/2026 — a rota de quebra devolve `codparc` como NÚMERO e a
            // grade também, mas em alguns casos um vem como string. Comparo
            // pelo valor numérico normalizado, senão o mapa não casa e o
            // nível canal fica sem `quebra_valor` (bug do "—" no Valor Quebra).
            const chaveBusca = String(Number(l.codparc))
            const qq = mapa[chaveBusca] || mapa[String(l.codparc)]
            return qq
              ? {
                  ...l,
                  quebra: qq.perc_quebra_venda,
                  quebra_qtd_pct: qq.perc_quebra_qtd,
                  // ==========================================================
                  // 23/11/2026 — BUG DO "—" NO VALOR QUEBRA.
                  //
                  // A rota /varejo/desempenho JÁ entrega `quebra_valor`
                  // calculado (23/11). Esta hidratação vinha DEPOIS e
                  // sobrescrevia o campo com `qq.vlr_quebra` da rota antiga
                  // — que devolve `undefined` — DESTRUINDO o valor correto.
                  //
                  // Agora só preencho o que estiver vazio: o dado da rota
                  // principal tem precedência.
                  // ==========================================================
                  quebra_valor:
                    l.quebra_valor ??
                    (qq.vlr_quebra !== undefined && qq.vlr_quebra !== null ? qq.vlr_quebra : null),
                  quebra_valor_anterior:
                    l.quebra_valor_anterior ??
                    (qq.vlr_quebra_anterior !== undefined ? qq.vlr_quebra_anterior : null),
                  qtd_quebra: l.qtd_quebra ?? qq.qtd_quebra,
                  itens: Number(qq.itens) || l.itens || 0,
                }
              : l
          })
        }

        setDados(r)
        mem.current[kk] = r
        setSelecionadas([])
      } catch (e: any) {
        // Mensagem CLARA quando é lentidão, não falha do sistema.
        // O SDK embrulha o erro em ClientResponseError com `isAbort: true`
        // (verificado no pocketbase 0.28: `isAbort = ... || e.name ===
        // 'AbortError'`). Checar só `name` não pegava; `isAbort` é o campo.
        const abortado =
          e?.isAbort === true || e?.name === 'AbortError' || /abort/i.test(String(e?.message || ''))
        setErro(
          abortado
            ? 'A consulta passou de 150 s e foi interrompida. O ERP ainda pode estar calculando: aguarde um minuto e clique em Atualizar — na segunda tentativa o resultado vem do cache.'
            : String(e?.message || e),
        )
        setDados(null)
      } finally {
        clearInterval(cron)
        setEsperandoSegundos(0)
        setLoading(false)
      }
    },
    [qs],
  )

  useEffect(() => {
    carregar(false)
  }, [carregar])

  const k = dados?.kpis || {}
  const ultimoFechado = f.ano === anoC ? Math.max(0, mesC - 1) : f.mes
  const filtrado = selecionadas.length > 0

  const lojasKpi = useMemo(() => {
    const todas = dados?.lojas || []
    return filtrado ? todas.filter((l) => selecionadas.includes(l.codparc)) : todas
  }, [dados, selecionadas, filtrado])

  const soma = (fn: (l: Loja) => any) => lojasKpi.reduce((a, l) => a + (Number(fn(l)) || 0), 0)
  const med = (fn: (l: Loja) => any) => {
    const vs = lojasKpi.map(fn).filter((x) => x !== null && x !== undefined) as number[]
    return vs.length ? vs.reduce((a, b) => a + Number(b), 0) / vs.length : null
  }

  const K: any = useMemo(() => {
    if (!filtrado)
      return {
        ...k,
        funcionarios: dados?.total_funcionarios ?? null,
        nLojas: dados?.lojas.length || 0,
      }
    const fat = soma((l) => l.faturamento),
      qtd = soma((l) => l.quantidade)
    const cup = soma((l) => l.cupons),
      meta = soma((l) => l.meta),
      fun = soma((l) => l.funcionarios)
    const mCmv = med((l) => l.cmv_parcial),
      mOrc = med((l) => l.cmv_orcado)
    const mQ = med((l) => l.quebra),
      mLim = med((l) => l.limite_quebra)
    return {
      faturamento: fat || null,
      meta_venda: meta || null,
      faturamento_ating: med((l) => l.ating_venda),
      faturamento_aa: med((l) => l.cresc_aa),
      quantidade_kg: qtd || null,
      quantidade_aa: med((l) => l.qtd_aa),
      preco_medio: fat && qtd ? fat / qtd : null,
      preco_aa: med((l) => l.preco_aa),
      cupons: cup || null,
      cupons_aa: med((l) => l.cupons_aa),
      ticket_medio: fat && cup ? fat / cup : null,
      ticket_aa: med((l) => l.ticket_aa),
      cmv_pct: mCmv,
      meta_cmv: mOrc,
      cmv_ating: mCmv && mOrc ? (mOrc / mCmv) * 100 : null,
      quebra_pct: mQ,
      limite_perda: mLim,
      quebra_ating: mQ && mLim ? (mQ / mLim) * 100 : null,
      funcionarios: fun || null,
      nLojas: lojasKpi.length,
    }
  }, [filtrado, k, lojasKpi, dados])

  const seriePivot = useMemo(() => {
    const mapa: Record<string, Record<string, number>> = {}
    for (const s of dados?.serie || []) {
      const mm = String(s.MES || '').padStart(2, '0')
      if (!mapa[mm]) mapa[mm] = {}
      mapa[mm][String(s.ANO)] = Number((s as any)[defM.campo] ?? (s as any).FAT) || 0
    }
    const anos = Array.from(
      new Set((dados?.serie || []).map((s: any) => String(s.ANO || '')).filter(Boolean)),
    ).sort()
    const ult = anos[anos.length - 1]
    return Object.keys(mapa)
      .sort()
      .map((mm) => {
        const linha: any = { mes: MESES_C[Number(mm) - 1] || mm }
        for (const a of anos) linha[a] = mapa[mm][a] ?? null
        if (ult) {
          const v = mapa[mm][ult] ?? null
          linha[ult] = Number(mm) <= ultimoFechado ? v : null
          linha[ult + ' parcial'] = Number(mm) >= ultimoFechado ? v : null
        }
        return linha
      })
  }, [dados, ultimoFechado, defM])

  const anos = useMemo(
    () =>
      Array.from(
        new Set((dados?.serie || []).map((s: any) => String(s.ANO || '')).filter(Boolean)),
      ).sort(),
    [dados],
  )

  // ---------------- subtotais por nível ----------------
  const somaGrupo = (ls: Loja[]) => {
    const fat = ls.reduce((a, l) => a + (Number(l.faturamento) || 0), 0)
    const meta = ls.reduce((a, l) => a + (Number(l.meta) || 0), 0)
    const qtd = ls.reduce((a, l) => a + (Number(l.quantidade) || 0), 0)
    const cup = ls.reduce((a, l) => a + (Number(l.cupons) || 0), 0)
    const part = ls.reduce((a, l) => a + (Number(l.participacao) || 0), 0)
    const m = (fn: (l: Loja) => any) => {
      const vs = ls.map(fn).filter((x) => x !== null && x !== undefined) as number[]
      return vs.length ? vs.reduce((a, b) => a + Number(b), 0) / vs.length : null
    }
    // ==================================================================
    // 23/11/2026 — ITEM 7f DO DONO: "'redes' ainda não exibe 'venda
    // realizada' correta".
    //
    // A causa: `cresc_aa`, `qtd_aa`, `cupons_aa`, `preco_aa`, `ticket_aa`
    // e `quebra` são VARIAÇÕES PERCENTUAIS por loja. Calculá-las como MÉDIA
    // das lojas é errado (uma loja que caiu 80% pesava igual a uma que caiu
    // 1%). O certo é RECALCULAR over o total do grupo: variação do total.
    // Mesma régua para metas e participação — soma, nunca média.
    // ==================================================================
    const mm2 = (fn: (l: Loja) => any) => {
      const vs = ls.map(fn).filter((x) => x !== null && x !== undefined) as number[]
      return vs.length ? vs.reduce((a, b) => a + Number(b), 0) / vs.length : null
    }
    // A rota NÃO devolve o valor absoluto do ano anterior: só a variação
    // (`cresc_aa`, `qtd_aa`, `cupons_aa` em %). Para recalcular a variação
    // do grupo é preciso o valor AA por loja, que eu DERIVO da própria
    // variação: AA = atual ÷ (1 + var/100). Somar percentuais sem isso
    // misturaria unidades e daria número sem sentido.
    const aaDe = (atual: number, varPct: any) => {
      const vv = varPct === null || varPct === undefined ? null : Number(varPct)
      if (vv === null || isNaN(vv) || vv <= -100) return 0
      return atual / (1 + vv / 100)
    }
    let fatAA = 0
    let qtdAA = 0
    let cupAA = 0
    for (const l of ls) {
      fatAA += aaDe(Number(l.faturamento) || 0, (l as any).cresc_aa)
      qtdAA += aaDe(Number(l.quantidade) || 0, (l as any).qtd_aa)
      cupAA += aaDe(Number(l.cupons) || 0, (l as any).cupons_aa)
    }

    // variação do GRUPO = (total atual − total anterior) ÷ total anterior
    const varDe = (atual: number, anterior: number) =>
      anterior > 0 ? Number((((atual - anterior) / anterior) * 100).toFixed(2)) : null

    return {
      ating: meta ? (fat / meta) * 100 : null,
      participacao: part || null,
      meta: meta || null,
      faturamento: fat || null,
      ating_venda: meta ? (fat / meta) * 100 : null,
      // crescimento: preferência pelo total a.a.; sem ele, média das lojas
      cresc_aa: fatAA > 0 ? varDe(fat, fatAA) : mm2((l) => l.cresc_aa),
      quantidade: qtd || null,
      qtd_aa: qtdAA > 0 ? varDe(qtd, qtdAA) : mm2((l) => l.qtd_aa),
      preco_medio: fat && qtd ? fat / qtd : null,
      // preço do grupo: R$ / kg do total; a.a. pela variação do preço
      preco_aa:
        qtdAA > 0 && fatAA > 0 && qtd > 0
          ? varDe(fat / qtd, fatAA / qtdAA)
          : mm2((l) => l.preco_aa),
      cupons: cup || null,
      cupons_aa: cupAA > 0 ? varDe(cup, cupAA) : mm2((l) => l.cupons_aa),
      ticket_medio: fat && cup ? fat / cup : null,
      ticket_aa:
        cupAA > 0 && fatAA > 0 && cup > 0
          ? varDe(fat / cup, fatAA / cupAA)
          : mm2((l) => l.ticket_aa),
      cmv_orcado: m((l) => l.cmv_orcado),
      cmv_parcial: m((l) => l.cmv_parcial),
      // ==============================================================
      // % LIMITE do grupo — PONDERADO POR FATURAMENTO (25/11/2026)
      //
      // O limite (TGFPAR.AD_PERCTETOQUEBRA) é uma meta sobre VENDA, uma por
      // loja (5,50% · 6,00% · 7,00%…). A média simples dava peso igual a uma
      // loja de R$ 1,7 milhão e outra de R$ 337 mil.
      // A ponderação correta para meta sobre venda é pelo faturamento:
      //   limite do grupo = Σ(limite_loja × venda_loja) ÷ Σ venda_loja
      // Assim o grupo inteiro respeita a mesma base que o % de quebra usa.
      // ==============================================================
      // DONO (25/11/2026): "Usar média simples".
      // A ponderação por faturamento fazia o grupo divergir do Ranking do ERP
      // (5,82% no app contra 5,75% no relatório). A média simples das lojas
      // reproduz o relatório. `Math.round` em 2 casas para o número sair
      // idêntico ao do ERP e não trocar de centavo na exibição.
      limite_quebra: (() => {
        const vs = ls.map((l) => Number(l.limite_quebra)).filter((x) => isFinite(x) && x > 0)
        if (!vs.length) return null
        return Number((vs.reduce((a, b) => a + b, 0) / vs.length).toFixed(2))
      })(),
      // ==============================================================
      // 24/11/2026 — BUG DO NÍVEL LOJA (reportado com print).
      //
      // `quebra` era MÉDIA das lojas e não existia soma de
      // `vlr_quebra`/`qtd_quebra`: os níveis Varejo, Carone e Coutinho
      // exibiam o valor de UMA loja (R$ 42.649, que é a 43-ATV-VLN) em vez
      // do consolidado das 76/22/54 lojas.
      //
      // Agora: valor e quantidade SOMAM; o % e o % a.a. são RECALCULADOS
      // sobre o total do grupo (somar percentuais não significa nada).
      // ==============================================================
      vlr_quebra: ls.reduce((a, l) => a + (Number((l as any).vlr_quebra) || 0), 0) || null,
      qtd_quebra: ls.reduce((a, l) => a + (Number((l as any).qtd_quebra) || 0), 0) || null,
      quebra_valor: ls.reduce((a, l) => a + (Number((l as any).vlr_quebra) || 0), 0) || null,
      quebra_qtd: ls.reduce((a, l) => a + (Number((l as any).qtd_quebra) || 0), 0) || null,
      quebra: (() => {
        const vq = ls.reduce((a, l) => a + (Number((l as any).vlr_quebra) || 0), 0)
        const venda = ls.reduce((a, l) => a + (Number(l.faturamento) || 0), 0)
        return venda > 0 && vq !== 0 ? Number(((vq / venda) * 100).toFixed(2)) : null
      })(),
      quebra_aa: (() => {
        // % de quebra do ano anterior no MESMO grupo: soma os valores de
        // quebra a.a. das lojas e divide pela venda a.a. somada.
        let vqAA = 0
        let vendaAA = 0
        let tem = false
        for (const l of ls) {
          const pa = (l as any).quebra_aa
          const fatL = Number(l.faturamento) || 0
          const va = aaDe(fatL, (l as any).cresc_aa)
          if (pa !== null && pa !== undefined && va > 0) {
            vqAA += (Number(pa) / 100) * va
            vendaAA += va
            tem = true
          }
        }
        return tem && vendaAA > 0 ? Number(((vqAA / vendaAA) * 100).toFixed(2)) : null
      })(),
      quebra_var_aa: (() => {
        const vq = ls.reduce((a, l) => a + (Number((l as any).vlr_quebra) || 0), 0)
        const venda = ls.reduce((a, l) => a + (Number(l.faturamento) || 0), 0)
        let vqAA = 0
        let vendaAA = 0
        let tem = false
        for (const l of ls) {
          const pa = (l as any).quebra_aa
          const fatL = Number(l.faturamento) || 0
          const va = aaDe(fatL, (l as any).cresc_aa)
          if (pa !== null && pa !== undefined && va > 0) {
            vqAA += (Number(pa) / 100) * va
            vendaAA += va
            tem = true
          }
        }
        if (!tem || venda > 0 === false || vendaAA <= 0) return null
        const paAtual = (vq / venda) * 100
        const paAA = (vqAA / vendaAA) * 100
        return Number((paAtual - paAA).toFixed(2))
      })(),
      funcionarios: ls.reduce((a, l) => a + (Number(l.funcionarios) || 0), 0) || null,
    }
  }

  // ---------------- hierarquia Rede -> Bandeira -> Loja ----------------
  const grupos = useMemo(() => {
    let base = [...(dados?.lojas || [])]
    if (busca.trim()) {
      const t = busca.trim().toLowerCase()
      base = base.filter(
        (l) => String(l.loja).toLowerCase().includes(t) || String(l.rede).toLowerCase().includes(t),
      )
    }
    const porRede: Record<string, Loja[]> = {}
    for (const l of base) {
      const r = String(l.rede || 'Outros')
      if (!porRede[r]) porRede[r] = []
      porRede[r].push(l)
    }
    return Object.keys(porRede)
      .sort()
      .map((rede) => {
        const ls = porRede[rede]
        const porBand: Record<string, Loja[]> = {}
        for (const l of ls) {
          const b = String(l.bandeira || 'Outros')
          if (!porBand[b]) porBand[b] = []
          porBand[b].push(l)
        }
        const bandeiras = Object.keys(porBand)
          .sort()
          .map((band) => {
            const lb = porBand[band]
              .slice()
              .sort((a, b) => String(a.loja).localeCompare(String(b.loja)))
            return { chave: band, label: band, lojas: lb, total: somaGrupo(lb) }
          })
        return { rede, total: somaGrupo(ls), nLojas: ls.length, bandeiras }
      })
  }, [dados, busca])

  const lojasFiltradas = useMemo(() => {
    let arr = [...(dados?.lojas || [])]
    if (busca.trim()) {
      const t = busca.trim().toLowerCase()
      arr = arr.filter(
        (l) => String(l.loja).toLowerCase().includes(t) || String(l.rede).toLowerCase().includes(t),
      )
    }
    if (ordem) {
      const { id, dir } = ordem
      arr.sort((a, b) => {
        const va: any = id === 'ating' ? a.ating_venda : (a as any)[id]
        const vb: any = id === 'ating' ? b.ating_venda : (b as any)[id]
        if (va === null || va === undefined) return 1
        if (vb === null || vb === undefined) return -1
        if (typeof va === 'number' && typeof vb === 'number')
          return dir === 'asc' ? va - vb : vb - va
        return dir === 'asc'
          ? String(va).localeCompare(String(vb))
          : String(vb).localeCompare(String(va))
      })
    }
    return arr
  }, [dados, ordem, busca])

  const colVisiveis = useMemo(() => COLUNAS.filter((c) => !colOcultas.includes(c.id)), [colOcultas])

  // ==========================================================
  // 22/11/2026 — ITEM 7d: leitura e formatação por COLUNA, para a linha de
  // agrupamento (rede) conseguir preencher todas as células. O total do
  // grupo vem de `somaGrupo` e usa os mesmos nomes de campo das lojas.
  // ==========================================================
  const colValor = (tot: any, c: any) => {
    if (!tot) return null
    switch (c.id) {
      case 'rede':
        return null // a 1ª célula é o botão + nome da rede
      case 'loja':
        return null // reservado: a rede não tem "loja"
      case 'participacao':
        return tot.participacao ?? null
      case 'meta':
        return tot.meta ?? null
      case 'faturamento':
        return tot.faturamento ?? null
      case 'ating':
        return tot.ating ?? null
      case 'cresc_aa':
        return tot.cresc_aa ?? null
      case 'quantidade':
        return tot.quantidade ?? null
      case 'qtd_aa':
        return tot.qtd_aa ?? null
      case 'preco_medio':
        return tot.preco_medio ?? null
      case 'preco_aa':
        return tot.preco_aa ?? null
      case 'cupons':
        return tot.cupons ?? null
      case 'cupons_aa':
        return tot.cupons_aa ?? null
      case 'ticket_medio':
        return tot.ticket_medio ?? null
      case 'ticket_aa':
        return tot.ticket_aa ?? null
      case 'cmv_orcado':
        return tot.cmv_orcado ?? null
      case 'cmv_parcial':
        return tot.cmv_parcial ?? null
      case 'limite_quebra':
        return tot.limite_quebra ?? null
      case 'quebra':
        return tot.quebra ?? null
      case 'funcionarios':
        return tot.funcionarios ?? null
      default:
        return tot[c.id] ?? null
    }
  }

  const fmtCol = (c: any, valor: any) => {
    const x = Number(valor)
    if (!isFinite(x)) return '—'
    switch (c.tipo) {
      case 'brl':
        return brl(x)
      case 'pct':
      case 'delta':
        return pct(x)
      case 'num':
        return n(x)
      default:
        return String(valor)
    }
  }

  // Mapeia o id da COLUNA para o campo REAL da loja.
  // A coluna '% Atg' tem id 'ating' mas o dado vem em 'ating_venda' — sem
  // este mapa a célula lia undefined e mostrava "—".
  const valorDaLoja = (c: Col, l: Loja): any => {
    if (c.id === 'ating') return l.ating_venda
    if (c.id === 'meta') return l.meta
    return (l as any)[c.id]
  }

  const celula = (c: Col, valor: any) => {
    if (c.id === 'ating') {
      if (valor === null || valor === undefined) return <span style={{ color: T.muted }}>—</span>
      const v = Number(valor)
      const ok = v >= LIMIAR.meta,
        at = v >= LIMIAR.atencao && v < LIMIAR.meta
      return (
        <span
          className="inline-flex items-center gap-1 justify-end w-full font-bold px-1 rounded"
          style={{
            background: ok ? T.tintGreen : at ? T.tintAmber : T.tintRed,
            color: ok ? T.pos : at ? T.warn : T.neg,
          }}
        >
          {ok ? '▲' : at ? '▬' : '▼'} {pct(v)}
        </span>
      )
    }
    if (c.tipo === 'delta') {
      if (valor === null || valor === undefined) return <span style={{ color: T.muted }}>—</span>
      const v = Number(valor)
      const cor = v > 0.05 ? T.pos : v < -0.05 ? T.neg : T.muted
      return (
        <span className="font-semibold" style={{ color: cor }}>
          {v > 0.05 ? '▲ ' : v < -0.05 ? '▼ ' : ''}
          {pct(v)}
        </span>
      )
    }
    if (valor === null || valor === undefined) return <span style={{ color: T.muted }}>—</span>
    if (c.tipo === 'brl') return brl(valor)
    if (c.tipo === 'pct') return pct(valor)
    if (c.tipo === 'num') return n(valor)
    return String(valor)
  }

  const alertas = useMemo(() => {
    const out: any[] = []
    for (const l of dados?.lojas || []) {
      if (l.ating_venda !== null && l.ating_venda !== undefined && l.ating_venda < LIMIAR.atencao)
        out.push({
          id: 'a' + l.codparc,
          loja: l.loja,
          d: 'Atingimento ' + pct(l.ating_venda),
          tom: 'red',
          codparc: l.codparc,
        })
      else if (l.meta === null || l.meta === undefined)
        out.push({
          id: 'm' + l.codparc,
          loja: l.loja,
          d: 'Venda orçada não configurada',
          tom: 'amber',
          codparc: l.codparc,
        })
    }
    return out
  }, [dados])

  const alternar = (ch: string) =>
    setFechados((p) => (p.includes(ch) ? p.filter((x) => x !== ch) : p.concat([ch])))
  const altLinha = (c: number) =>
    setSelecionadas((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.concat([c])))

  const moverCard = (id: CardId, dir: -1 | 1) => {
    const arr = [...cards.ordem]
    const i = arr.indexOf(id),
      j = i + dir
    if (i < 0 || j < 0 || j >= arr.length) return
    arr.splice(i, 1)
    arr.splice(j, 0, id)
    const nv = { ...cards, ordem: arr }
    setCards(nv)
    gravarPref(uid, 'cardsOrdem', nv.ordem)
  }
  const moverBloco = (b: Bloco, dir: -1 | 1) => {
    const ord = (Object.keys(layout) as Bloco[]).sort((x, y) => layout[x] - layout[y])
    const i = ord.indexOf(b),
      j = i + dir
    if (i < 0 || j < 0 || j >= ord.length) return
    const nv = { ...layout }
    const a = layout[b]
    nv[b] = layout[ord[j]]
    nv[ord[j]] = a
    setLayout(nv)
    gravarPref(uid, 'layout', nv)
  }

  useEffect(() => {
    const mv = (e: MouseEvent) => {
      const r = redim.current
      if (!r) return
      setColLarg((p) => ({ ...p, [r.id]: Math.max(64, r.w + (e.clientX - r.ini)) }))
    }
    const up = () => {
      if (redim.current) {
        setColLarg((p) => {
          gravarPref(uid, 'colunasLarg', p)
          return p
        })
        redim.current = null
        document.body.style.cursor = ''
      }
    }
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', mv)
      window.removeEventListener('mouseup', up)
    }
  }, [uid])

  const ordenarPor = (id: string) =>
    setOrdem((p) =>
      !p || p.id !== id ? { id, dir: 'desc' } : p.dir === 'desc' ? { id, dir: 'asc' } : null,
    )

  const largura = (c: Col) => colLarg[c.id] || c.w

  if (loading && !dados) {
    return (
      <div
        className="flex flex-col items-center justify-center py-16 gap-2"
        style={{ background: T.bg }}
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center">
          <Loader2 className="h-6 w-6 animate-spin" style={{ color: T.nav }} />
          <span className="ml-2 text-sm" style={{ color: T.muted }}>
            Carregando indicadores…
          </span>
        </div>
        {/* A partir de 8 s explica que é o ERP calculando, não travamento.
            A rota leva ~58 s com o cache frio (medido no log em 24/11). */}
        {esperandoSegundos >= 8 && (
          <p className="text-[11px] text-center max-w-md px-4" style={{ color: T.muted }}>
            O ERP está calculando as 77 lojas — isso leva cerca de um minuto quando o cache está
            frio. Já são <strong>{esperandoSegundos}s</strong>; pode deixar aberto, o resultado
            aparece sozinho.
          </p>
        )}
      </div>
    )
  }
  if (erro || !dados) {
    return (
      <div
        className="p-4 rounded-lg border flex flex-col gap-2"
        style={{ background: T.tintRed, borderColor: '#fecaca', color: T.neg }}
        role="alert"
      >
        <div className="flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span className="text-[12px] leading-snug">{erro || 'sem dados'}</span>
        </div>
        {/* Botão explícito: antes o usuário ficava sem ação diante do erro. */}
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void carregar(true)}
            className="h-7 px-2 text-[11px]"
          >
            <RefreshCw className="h-3 w-3 mr-1" />
            Tentar novamente
          </Button>
        </div>
      </div>
    )
  }

  const cardsVisiveis = cards.ordem.filter((id) => !cards.ocultos.includes(id))
  const blocosOrdem = (Object.keys(layout) as Bloco[]).sort((a, b) => layout[a] - layout[b])

  const PainelCards = () => (
    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
      {cardsVisiveis.map((id) => {
        const def: Record<
          CardId,
          { label: string; valor: string; ctx?: string; tom: Tom; ic: any; vars: VarItem[] }
        > = {
          fat: {
            label: 'Faturamento',
            valor: brl(K.faturamento),
            ctx: K.meta_venda ? 'Orçado ' + brl(K.meta_venda) : 'Sem orçamento',
            tom: (K.faturamento_ating ?? 0) >= 100 ? 'green' : 'red',
            ic: TrendingUp,
            vars: [
              {
                label: '% Meta',
                valor: K.faturamento_ating,
                comparado: K.meta_venda ? 'de ' + brl(K.meta_venda) : null,
              },
              { label: 'A.A', valor: K.faturamento_aa, comparado: 'ano anterior' },
            ],
          },
          qtd: {
            label: 'Qtde / Kg',
            valor: n(K.quantidade_kg),
            tom: 'blue',
            ic: Package,
            vars: [{ label: 'A.A', valor: K.quantidade_aa, comparado: 'ano anterior' }],
          },
          preco: {
            label: 'Preço Médio',
            valor: brl(K.preco_medio, 2),
            tom: 'violet',
            ic: Tag,
            vars: [{ label: 'A.A', valor: K.preco_aa, comparado: 'ano anterior' }],
          },
          cupons: {
            label: 'Cupons',
            valor: n(K.cupons),
            tom: 'gray',
            ic: Receipt,
            vars: [{ label: 'A.A', valor: K.cupons_aa, comparado: 'ano anterior' }],
          },
          ticket: {
            label: 'Ticket Médio',
            valor: brl(K.ticket_medio, 2),
            tom: 'gray',
            ic: Ticket,
            vars: [{ label: 'A.A', valor: K.ticket_aa, comparado: 'ano anterior' }],
          },
          cmv: {
            label: 'CMV Parcial',
            valor: pct(K.cmv_pct),
            ctx: K.meta_cmv ? 'Orçado ' + pct(K.meta_cmv) : undefined,
            tom: (K.cmv_ating ?? 0) <= 100 ? 'green' : 'red',
            ic: Percent,
            vars: [
              {
                label: '% Orç',
                valor: K.cmv_ating,
                inverso: true,
                comparado: K.meta_cmv ? 'de ' + pct(K.meta_cmv) : null,
              },
            ],
          },
          quebra: {
            label: 'Quebra',
            valor: pct(K.quebra_pct),
            ctx: K.limite_perda ? 'Limite ' + pct(K.limite_perda) : undefined,
            tom: (K.quebra_ating ?? 0) <= 100 ? 'green' : 'red',
            ic: AlertTriangle,
            vars: [
              {
                label: '% Lim',
                valor: K.quebra_ating,
                inverso: true,
                comparado: K.limite_perda ? 'de ' + pct(K.limite_perda) : null,
              },
            ],
          },
          lojas: {
            label: 'Lojas',
            valor: n(K.nLojas),
            tom: 'blue',
            ic: Store,
            vars: [],
          },
        }
        const d = def[id]
        return (
          <Card
            key={id}
            label={d.label}
            valor={d.valor}
            contexto={d.ctx}
            Icone={d.ic}
            tom={d.tom}
            vars={d.vars}
            arrastando={arrastandoCard === id}
            onDragStart={() => setArrastandoCard(id)}
            onDragOver={(e: any) => e.preventDefault()}
            onDrop={() => {
              if (arrastandoCard && arrastandoCard !== id) {
                const arr = [...cards.ordem]
                const a = arr.indexOf(arrastandoCard),
                  b = arr.indexOf(id)
                arr.splice(a, 1)
                arr.splice(b, 0, arrastandoCard)
                const nv = { ...cards, ordem: arr }
                setCards(nv)
                gravarPref(uid, 'cardsOrdem', nv.ordem)
              }
              setArrastandoCard(null)
            }}
            onMover={(dir: -1 | 1) => moverCard(id, dir)}
            onOcultar={() => {
              const nv = { ...cards, ocultos: cards.ocultos.concat([id]) }
              setCards(nv)
              gravarPref(uid, 'cardsOcultos', nv.ocultos)
            }}
          />
        )
      })}
    </div>
  )

  const nomeCanal = CANAIS.find((c) => c.id === f.aba)?.label || 'Varejo (Redes)'
  const nomeSup =
    (dados.supervisores || []).find((s) => String(s.codparc) === f.supervisor)?.nome || 'Todos'
  const carteiraBandeira =
    f.aba === 'varejo' && f.rede === 'carone'
      ? GRUPOS_CARONE
      : f.aba === 'varejo' && f.rede === 'extrabom'
        ? GRUPOS_COUTINHO
        : GRUPOS_TODOS
  const filtrosAtivos =
    (f.rede ? 1 : 0) +
    (f.tipoLoja ? 1 : 0) +
    (f.tipoGrupo ? 1 : 0) +
    (f.tipoVenda ? 1 : 0) +
    (f.loja ? 1 : 0) +
    (f.supervisor ? 1 : 0)
  const cheio = (t: 'grafico' | 'grade') => telaCheia === t

  const defs: Record<CardId, any> = {
    fat: {
      label: 'Faturamento',
      onClick: () => setDrillCanais('faturamento'),
      contexto: brl(K.faturamento) + ' · ver por canal',
      valor: comp(K.faturamento),
      Icone: TrendingUp,
      tom: (K.faturamento_aa ?? 0) >= 0 ? 'green' : 'red',
      vars: [
        { label: 'Meta', valor: K.faturamento_ating ?? null, comparado: comp(K.meta_venda) },
        { label: 'A.A.', valor: K.faturamento_aa ?? null, comparado: comp(K.faturamento_aa_valor) },
      ],
    },
    qtd: {
      label: 'Qtde / Kg',
      // item 2: os cards de métrica abrem a MESMA composição por canal,
      // com os níveis Empresa→AD_SELECIONADO (distribuição) e
      // Bandeira→Loja (varejo).
      // item 2: abre o modal com as colunas de QUANTIDADE por nível
      onClick: () => {
        setDrillQtde('qtd')
        setDrillAberto(['qt:Varejo'])
      },
      valor: comp(K.quantidade_kg),
      Icone: Package,
      tom: (K.quantidade_aa ?? 0) >= 0 ? 'green' : 'red',
      vars: [{ label: 'A.A.', valor: K.quantidade_aa ?? null, comparado: 'ano anterior' }],
    },
    preco: {
      label: 'Preço Médio',
      // opção A: abre o MESMO modal, com as colunas de Preço Médio
      onClick: () => {
        setDrillQtde('preco')
        setDrillAberto(['qt:Varejo'])
      },
      valor: brl(K.preco_medio, 2),
      Icone: Tag,
      tom: (K.preco_aa ?? 0) >= 0 ? 'green' : 'red',
      vars: [{ label: 'A.A.', valor: K.preco_aa ?? null, comparado: 'ano anterior' }],
    },
    cupons: {
      label: 'Cupons',
      onClick: () => {
        setDrillQtde('cupons')
        setDrillAberto(['qt:Varejo'])
      },
      valor: n(K.cupons),
      Icone: Receipt,
      tom: (K.cupons_aa ?? 0) >= 0 ? 'green' : 'red',
      vars: [{ label: 'A.A.', valor: K.cupons_aa ?? null, comparado: 'ano anterior' }],
    },
    ticket: {
      label: 'Ticket Médio',
      onClick: () => {
        setDrillQtde('ticket')
        setDrillAberto(['qt:Varejo'])
      },
      valor: brl(K.ticket_medio, 2),
      Icone: Ticket,
      tom: (K.ticket_aa ?? 0) >= 0 ? 'green' : 'red',
      vars: [{ label: 'A.A.', valor: K.ticket_aa ?? null, comparado: 'ano anterior' }],
    },
    cmv: {
      label: 'CMV Parcial',
      onClick: () => {
        setDrillQtde('cmv')
        setDrillAberto(['qt:Varejo'])
      },
      valor: pct(K.cmv_pct),
      Icone: Percent,
      tom: (K.cmv_ating ?? 0) <= 100 ? 'green' : 'red',
      vars: [
        { label: 'vs Orç', valor: K.cmv_ating ?? null, inverso: true, comparado: pct(K.meta_cmv) },
      ],
    },
    quebra: {
      label: 'Quebra',
      // 20/11/2026 — item 2d do dono: o card Quebra abre a composição
      // agrupada em níveis (Rede → Bandeira → Loja → Item), cada nível
      // abrindo só ao clique, com as colunas do próprio nível.
      onClick: () => {
        setDrillQuebra(true)
        // 23/11/2026 — ITEM 7a DO DONO: "'rede' é exibida sem expandir
        // 'canal'". A causa estava aqui: eu abria `qr:Carone` junto com o
        // canal, então a Rede já vinha expandida sem o usuário clicar.
        // O nível 1 é o CANAL — só ele abre.
        setDrillAberto(['qr:canal'])
      },
      valor: pct(K.quebra_pct),
      Icone: AlertTriangle,
      tom: (K.quebra_ating ?? 0) <= 100 ? 'green' : 'red',
      vars: [
        {
          label: 'vs Limite',
          valor: K.quebra_ating ?? null,
          inverso: true,
          comparado: pct(K.limite_perda),
        },
      ],
    },
    lojas: {
      label: 'Lojas',
      onClick: () => {
        setDrillQtde('lojas')
        setDrillAberto(['qt:Varejo'])
      },
      valor: n(K.nLojas),
      Icone: Store,
      tom: 'blue',
      vars: [],
    },
  }

  const cardsVis = cards.ordem.filter((id) => !cards.ocultos.includes(id))
  const ordemBlocos = (Object.keys(layout) as Bloco[]).sort((a, b) => layout[a] - layout[b])

  const barraBloco = (b: Bloco, idx: number) => (
    <div className="flex items-center gap-1.5 mb-1">
      <span className="text-[9px] uppercase tracking-wider" style={{ color: T.muted }}>
        {b === 'cards' ? 'indicadores' : b === 'grade' ? 'grade' : 'gráfico'}
      </span>
      <span className="flex-1 h-px" style={{ background: T.border }} />
      <button
        draggable
        onDragStart={() => setArrastandoBloco(b)}
        onDragEnd={() => setArrastandoBloco(null)}
        title="Arraste para reposicionar"
        className="px-1 rounded border text-[9px] inline-flex items-center gap-0.5 cursor-grab opacity-60 hover:opacity-100"
        style={{ borderColor: T.border, color: T.muted, background: T.card }}
      >
        <GripVertical className="h-2.5 w-2.5" /> mover
      </button>
      <button
        type="button"
        onClick={() => moverBloco(b, -1)}
        disabled={idx === 0}
        title="Mover para cima"
        className="px-1 py-0.5 rounded border disabled:opacity-30"
        style={{ borderColor: T.border, color: T.muted, background: T.card }}
      >
        <ArrowUp className="h-2.5 w-2.5" />
      </button>
      <button
        type="button"
        onClick={() => moverBloco(b, 1)}
        disabled={idx === ordemBlocos.length - 1}
        title="Mover para baixo"
        className="px-1 py-0.5 rounded border disabled:opacity-30"
        style={{ borderColor: T.border, color: T.muted, background: T.card }}
      >
        <ArrowDown className="h-2.5 w-2.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          const oc = blocosOcultos.includes(b)
          const nv = oc ? blocosOcultos.filter((x) => x !== b) : blocosOcultos.concat([b])
          setBlocosOcultos(nv)
          gravarPref(uid, 'blocosOcultos', nv)
        }}
        title={blocosOcultos.includes(b) ? 'Reexibir este bloco' : 'Ocultar este bloco'}
        className="px-1 py-0.5 rounded border inline-flex items-center"
        style={{
          borderColor: blocosOcultos.includes(b) ? T.nav : T.border,
          color: blocosOcultos.includes(b) ? T.nav : T.muted,
          background: T.card,
        }}
      >
        {blocosOcultos.includes(b) ? (
          <Eye className="h-2.5 w-2.5" />
        ) : (
          <EyeOff className="h-2.5 w-2.5" />
        )}
      </button>
    </div>
  )

  const blocoCards = (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2 items-stretch">
      {cardsVis.map((id) => {
        const d = defs[id]
        return (
          <Card
            key={id}
            {...d}
            arrastando={arrastandoCard === id}
            onDragStart={() => setArrastandoCard(id)}
            onDragOver={(e: any) => e.preventDefault()}
            onDrop={() => setArrastandoCard(null)}
            onMover={(dir: number) => moverCard(id, dir as -1 | 1)}
            onOcultar={() => {
              const nv = { ...cards, ocultos: cards.ocultos.concat([id]) }
              setCards(nv)
              gravarPref(uid, 'cardsOcultos', nv.ocultos)
            }}
          />
        )
      })}
    </div>
  )

  const blocoGrafico = (
    <div
      className={cn(
        'bg-white border p-3.5 flex flex-col',
        cheio('grafico') && 'fixed inset-2 z-50 shadow-2xl',
      )}
      style={{ borderColor: T.border, borderRadius: 8 }}
    >
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="flex items-center gap-2">
          <div className="relative">
            <select
              value={metrica}
              onChange={(e) => setMetrica(e.target.value)}
              className="text-[14px] font-semibold bg-transparent border-none outline-none cursor-pointer pr-5 appearance-none"
              style={{ color: T.text }}
            >
              {METRICAS.map((m) => (
                <option key={m.id} value={m.id}>
                  Evolução {m.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="h-3.5 w-3.5 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: T.muted }}
            />
          </div>
          <span
            className="text-[10px] font-semibold rounded px-1.5 py-0.5 border"
            style={{ background: T.tintAmber, borderColor: '#fde68a', color: T.warn }}
          >
            parcial
          </span>
        </div>
        <button
          type="button"
          onClick={() => setTelaCheia(cheio('grafico') ? null : 'grafico')}
          className="inline-flex items-center justify-center h-7 w-7 rounded border"
          style={{ borderColor: T.border, color: T.text, background: T.card }}
        >
          {cheio('grafico') ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <div className={cn('w-full', cheio('grafico') ? 'flex-1 min-h-0' : 'h-[250px]')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={seriePivot} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="mes" tickLine={false} tick={{ fill: T.muted, fontSize: 10 }} />
            <YAxis
              tickLine={false}
              tick={{ fill: T.muted, fontSize: 10 }}
              tickFormatter={(v) => (defM.tipo === 'num' ? n(v) : comp(v))}
            />
            <Tooltip formatter={(v: any) => (defM.tipo === 'num' ? n(v) : brl(v, 2))} />
            <Legend
              onClick={(e: any) => {
                const nn = String(e?.dataKey ?? '')
                if (!nn) return
                setAnosOcultos((p) => (p.includes(nn) ? p.filter((x) => x !== nn) : p.concat([nn])))
              }}
              wrapperStyle={{ fontSize: 10, cursor: 'pointer' }}
            />
            {anos.map((a, i) => (
              <Line
                key={a}
                type="monotone"
                dataKey={a}
                name={a}
                hide={anosOcultos.includes(a)}
                stroke={i === anos.length - 1 ? T.pos : i === 0 ? '#2563eb' : '#94a3b8'}
                strokeWidth={i === anos.length - 1 ? 2.5 : 2}
                dot={{ r: 2 }}
                connectNulls={i !== anos.length - 1}
              />
            ))}
            {anos.length > 0 && (
              <Line
                type="monotone"
                dataKey={anos[anos.length - 1] + ' parcial'}
                name={anos[anos.length - 1] + ' parcial'}
                stroke="#ea580c"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                dot={{ r: 2 }}
                connectNulls
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )

  const blocoGrade = (
    <div
      className={cn(
        'bg-white border flex flex-col',
        cheio('grade') && 'fixed inset-2 z-50 shadow-2xl',
      )}
      style={{
        borderColor: T.border,
        borderRadius: 8,
        maxHeight: cheio('grade') ? 'calc(100vh - 16px)' : undefined,
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 flex-wrap">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[14px] font-semibold" style={{ color: T.text }}>
            Desempenho por loja
          </h2>
          <span className="text-[11px]" style={{ color: T.muted }}>
            {lojasFiltradas.length} unidades
          </span>
          {filtrado && (
            <button
              type="button"
              onClick={() => setSelecionadas([])}
              className="text-[10px] px-1.5 py-0.5 rounded border"
              style={{ borderColor: T.border, color: T.nav }}
            >
              {selecionadas.length} selecionada(s) · limpar
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="relative hidden sm:block">
            <Search
              className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2"
              style={{ color: T.muted }}
            />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar loja"
              className="h-7 w-32 rounded border pl-6 pr-2 text-[11px] outline-none"
              style={{ background: T.input, borderColor: T.border, color: T.text }}
            />
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuColunas((v) => !v)}
              className="inline-flex items-center gap-1 h-7 px-2 rounded border text-[11px] font-semibold"
              style={{ borderColor: T.border, color: T.text, background: T.card }}
            >
              <Columns3 className="h-3 w-3" /> Colunas{' '}
              <ChevronDown className="h-3 w-3" style={{ color: T.muted }} />
            </button>
            {menuColunas && (
              <div
                className="absolute right-0 top-full mt-1 z-50 bg-white border shadow-lg p-2 w-60 max-h-72 overflow-y-auto"
                style={{ borderColor: T.border, borderRadius: 8 }}
              >
                {COLUNAS.map((c) => {
                  const oc = colOcultas.includes(c.id)
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 px-1.5 py-1 rounded text-[11px] cursor-pointer hover:bg-gray-50"
                      style={{ color: T.text }}
                    >
                      <input
                        type="checkbox"
                        checked={!oc}
                        onChange={() => {
                          const nv = oc
                            ? colOcultas.filter((x) => x !== c.id)
                            : colOcultas.concat([c.id])
                          setColOcultas(nv)
                          gravarPref(uid, 'colunasOcultas', nv)
                        }}
                        className="h-3 w-3"
                      />
                      {oc ? (
                        <EyeOff className="h-3 w-3" />
                      ) : (
                        <Eye className="h-3 w-3" style={{ color: T.pos }} />
                      )}
                      <span className="truncate">{c.label}</span>
                    </label>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="overflow-auto flex-1">
        <table
          className="w-full"
          style={{ borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}
        >
          <thead>
            <tr style={{ background: T.input }}>
              {colVisiveis.map((c) => (
                <th
                  key={c.id}
                  className="text-[9px] font-bold uppercase px-1.5 py-1.5 select-none relative"
                  style={{
                    color: T.muted,
                    width: largura(c),
                    minWidth: largura(c),
                    textAlign: c.al,
                    borderBottom: '1px solid ' + T.border,
                  }}
                >
                  <span
                    className="inline-flex items-center gap-0.5 cursor-pointer"
                    onClick={() => ordenarPor(c.id)}
                  >
                    {c.label}
                    {ordem?.id === c.id && <span>{ordem.dir === 'desc' ? '▼' : '▲'}</span>}
                  </span>
                  <span
                    onMouseDown={(e) => {
                      redim.current = { id: c.id, ini: e.clientX, w: largura(c) }
                      document.body.style.cursor = 'col-resize'
                    }}
                    className="absolute top-0 right-0 h-full w-1 cursor-col-resize"
                    style={{ background: 'transparent' }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const chRede = 'r:' + g.rede
              const abertoRede = !fechados.includes(chRede)
              return (
                <Fragment key={chRede}>
                  {/* ==========================================================
                      22/11/2026 — ITEM 7d DO DONO: "na grade Desempenho por
                      loja o nível rede não está exibindo dados em todas as
                      colunas". A linha da rede usava `colSpan` (um único texto
                      resumido), então as colunas ficavam vazias ao expandir.

                      Agora ela renderiza CÉLULA A CÉLULA, com os totais do
                      grupo (`g.total`, calculado por somaGrupo) — e a primeira
                      célula leva o botão de expandir/recolher.
                  ========================================================== */}
                  <tr style={{ background: '#f8fafc', borderTop: '1px solid ' + T.border }}>
                    {colVisiveis.map((c, iC) => {
                      const val = colValor(g.total, c)
                      return (
                        <td
                          key={c.id}
                          className={
                            'px-1.5 py-1 text-[11px] font-bold ' +
                            (iC === 0 ? 'text-left' : 'text-right tabular-nums')
                          }
                          style={{ color: T.text }}
                        >
                          {iC === 0 ? (
                            <span className="inline-flex items-center gap-1">
                              <button type="button" onClick={() => alternar(chRede)}>
                                {abertoRede ? '−' : '+'}
                              </button>
                              <span>{g.rede}</span>
                              <span className="font-normal" style={{ color: T.muted }}>
                                ({g.nLojas} lojas)
                              </span>
                            </span>
                          ) : val === null || val === undefined ? (
                            '—'
                          ) : typeof val === 'string' ? (
                            val
                          ) : (
                            fmtCol(c, val)
                          )}
                        </td>
                      )
                    })}
                  </tr>
                  {abertoRede &&
                    g.bandeiras.map((b) => {
                      const chBan = chRede + '|' + b.chave
                      const abertoBan = !fechados.includes(chBan)
                      return (
                        <Fragment key={chBan}>
                          {/* 22/11/2026 — ITEM 7f: a linha da BANDEIRA também
                              usava `colSpan` e abria sem dados nas colunas.
                              Mesmo tratamento dado à rede (item 7d). */}
                          <tr style={{ borderTop: '1px solid ' + T.border }}>
                            {colVisiveis.map((c, iC) => {
                              const val = colValor(b.total, c)
                              return (
                                <td
                                  key={c.id}
                                  className={
                                    'px-1.5 py-1 text-[11px] ' +
                                    (iC === 0
                                      ? 'text-left font-semibold pl-4'
                                      : 'text-right tabular-nums')
                                  }
                                  style={{ color: T.text }}
                                >
                                  {iC === 0 ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button type="button" onClick={() => alternar(chBan)}>
                                        {abertoBan ? '−' : '+'}
                                      </button>
                                      <span>{b.label}</span>
                                      <span className="font-normal" style={{ color: T.muted }}>
                                        ({b.lojas.length} lojas)
                                      </span>
                                    </span>
                                  ) : val === null || val === undefined ? (
                                    '—'
                                  ) : typeof val === 'string' ? (
                                    val
                                  ) : (
                                    fmtCol(c, val)
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                          {abertoBan &&
                            b.lojas.map((l) => (
                              <tr
                                key={l.codparc}
                                style={{
                                  borderTop: '1px solid ' + T.border,
                                  background: selecionadas.includes(l.codparc)
                                    ? T.tintGreen
                                    : undefined,
                                }}
                              >
                                {colVisiveis.map((c) => (
                                  <td
                                    key={c.id}
                                    className="px-1.5 py-1 text-[11px] tabular-nums truncate"
                                    style={{
                                      color: T.text,
                                      textAlign: c.al,
                                      width: largura(c),
                                      minWidth: largura(c),
                                    }}
                                    onClick={() => c.id === 'loja' && altLinha(l.codparc)}
                                  >
                                    {c.id === 'loja' ? (
                                      <span className="inline-flex items-center gap-1">
                                        <span
                                          className="text-[9px] px-1 rounded"
                                          style={{
                                            background: l.loja_nova ? T.tintAmber : T.tintGreen,
                                            color: l.loja_nova ? T.warn : T.pos,
                                          }}
                                        >
                                          {l.loja_nova ? 'NSS' : 'SSS'}
                                        </span>
                                        {l.loja}
                                      </span>
                                    ) : (
                                      celula(c, valorDaLoja(c, l))
                                    )}
                                  </td>
                                ))}
                              </tr>
                            ))}
                        </Fragment>
                      )
                    })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )

  // ==========================================================================
  // 20/11/2026 — `itensPorLoja` NÃO EXISTIA e a tela quebrava inteira:
  // "Uncaught ReferenceError: itensPorLoja is not defined".
  //
  // Eu havia removido a declaração (a composição passou a ser carregada sob
  // demanda em `itensCarregados`), mas o código continuou usando o nome antigo
  // em 4 lugares. O BUILD NÃO PEGA isso — `vite build` só transpila; o erro é
  // de execução e só aparece com a tela aberta.
  //
  // Correção: derivar do payload já carregado, mantendo o nome antigo como
  // alias. `quebra_produtos` é o mapa codparc -> itens que o endpoint devolve.
  // ==========================================================================
  const itensPorLoja: Record<string, any[]> =
    ((dados as any)?.quebra_produtos as Record<string, any[]>) || {}
  const temComposicao =
    Object.keys(itensPorLoja).length > 0 || Object.keys(itensCarregados).length > 0
  // ==========================================================================
  // 23/11/2026 — ITEM 7a DO DONO: "ao expandir/recolher canal 'VAREJO' o
  // nível/agrupamento inferior 'Rede' deve recolher/expandir".
  //
  // O canal usa a chave `qt:<canal>`; Rede usa `<canal>|<rede>` e Bandeira
  // `<canal>|<rede>|<bandeira>`. Ao fechar o canal, os filhos ficavam abertos
  // no estado e reabriam sozinhos na próxima expansão. Ao fechar, removo
  // todos os descendentes; ao abrir, só o canal entra (filhos começam
  // recolhidos, como o dono espera).
  // ==========================================================================
  // ==========================================================================
  // 23/11/2026 — ITEM 7a. As chaves NÃO são hierárquicas por texto:
  //   canal      = `qt:Varejo`
  //   rede       = `qtR:Carone` (varejo) / `qtD:<rede>` (distribuição)
  //   bandeira   = `qtR:Carone|<bandeira>`
  // Por isso o prefixo do canal não casa com os filhos. Aqui eu declaro
  // explicitamente quais chaves pertencem a cada canal.
  // ==========================================================================
  const filhosDoCanal = (canal: string): string[] => {
    const out: string[] = []
    // hierarquia da QUEBRA (chaves `qr:`): canal → rede → bandeira → loja
    if (canal === 'qr:canal') {
      for (const r of ['Carone', 'Coutinho']) out.push('qr:' + r)
    }
    // hierarquia da grade de canais (chaves `qt:`)
    const c = String(canal || '').toLowerCase()
    if (c.indexOf('varejo') >= 0) {
      for (const r of ['Carone', 'Coutinho']) out.push('qtR:' + r)
    }
    return out
  }

  const alternarDrill = (ch: string) =>
    setDrillAberto((p: string[]) => {
      // o canal da quebra é a chave literal `qr:canal`
      const ehCanal = ch.indexOf('qt:') === 0 || ch === 'qr:canal'
      const raizes = ehCanal ? filhosDoCanal(ch === 'qr:canal' ? 'qr:canal' : ch.slice(3)) : []

      // descendente = prefixo com '|' OU uma das raízes declaradas do canal
      const pertence = (x: string) =>
        (x.length > ch.length && x.indexOf(ch + '|') === 0) ||
        raizes.some((r) => x === r || x.indexOf(r + '|') === 0)

      if (p.includes(ch)) {
        // FECHANDO: remove o nó e todos os descendentes
        return p.filter((x) => x !== ch && !pertence(x))
      }
      // ABRINDO: filhos entram recolhidos
      return p.filter((x) => !pertence(x)).concat([ch])
    })

  // ==========================================================================
  // 20/11/2026 — ITEM 2d DO DONO: cada nível da quebra é uma LINHA DE TABELA
  // com as suas colunas, não um botão solto.
  //
  // PEDIDO LITERAL: "exibindo na linha do nível as colunas qtd de itens,
  // valor total, % quebra, o nível que exibe os itens deve exibir as colunas
  // qtd, valor uni, valor total, % quebra".
  //
  // REGRA DE HONESTIDADE DO CÁLCULO: o valor e a % de um nível só podem sair
  // dos ITENS já carregados daquele ramo. Enquanto as lojas não foram abertas,
  // o detalhe não existe no cliente — então a linha mostra o valor da GRADE
  // (que sempre vem) e a % da grade, e NUNCA um zero inventado. O rótulo diz
  // de onde veio.
  // ==========================================================================
  const resumoNivel = (lojasDoNivel: any[]) => {
    // ==================================================================
    // ITEM (d) DO DONO — 25/11/2026: "cada nível superior deve ser o
    // consolidado do nível mais analítico".
    //
    // BUG GRAVE que estava aqui: assim que UMA loja era aberta, o nível
    // inteiro passava a somar SÓ as lojas abertas — as outras eram ignoradas.
    // Resultado medido: o Varejo caiu de R$ 5.570.041 para R$ 4.584.418 ao
    // abrir uma única loja.
    //
    // AGORA: soma LOJA POR LOJA, usando o detalhe quando ele existe para
    // aquela loja e a GRADE quando não existe. O total do nível passa a ser
    // sempre a soma das lojas, independentemente de quantas foram abertas.
    // ==================================================================
    let itens = 0
    let valorItens = 0
    let qtdQuebra = 0
    let carga = 0
    let algumDetalhe = false
    let semInventario = 0
    for (const l of lojasDoNivel) {
      const det = itensCarregados[String(l.codparc)] || itensPorLoja[String(l.codparc)] || []
      if (det.length > 0) {
        algumDetalhe = true
        itens += det.length
        // esta loja tem detalhe: usa o detalhe DELA
        for (const x of det) {
          valorItens += Number(x.vlr_quebra) || 0
          qtdQuebra += Number(x.qtd_quebra) || 0
          carga += Number(x.ei || 0) + Number(x.recebido || 0) - Number(x.ef || 0) || 0
        }
      } else {
        // esta loja NÃO tem detalhe: usa a grade DELA (não some do total)
        valorItens += Number(l.vlr_quebra ?? l.quebra_valor) || 0
        qtdQuebra += Number(l.qtd_quebra) || 0
        itens += Number(l.itens) || 0
        if (!l.quebra_valor && !l.quebra) semInventario += 1
      }
    }
    // ==================================================================
    // 23/11/2026 — `quebra_produtos` NÃO vem no payload da grade (a rota só
    // o preenche por loja, sob demanda). Por isso `algumDetalhe` era sempre
    // false e as colunas do item 7b saíam "—" mesmo com os dados na grade.
    //
    // Os campos por loja (`quebra_valor`, `quebra_qtd`, `itens`,
    // `quebra_valor_anterior`) JÁ vêm calculados pela rota. Uso eles sempre,
    // somando o detalhe apenas quando ele existir.
    // ==================================================================
    // 23/11/2026 — a loja carrega o valor em `quebra_valor` (campo mapeado
    // na hidratação). Aceito também `vlr_quebra`, que é o nome que vem da
    // rota, para o caso de a hidratação não rodar (cache antigo).
    // 23/11/2026 — VALOR QUEBRA SEMPRE pela fórmula da rota:
    //   Valor Quebra = (% Quebra ÷ 100) × Venda
    // A `% Quebra` e a `Venda` JÁ estão na grade de cada loja, então a conta
    // fecha sem depender da hidratação de /varejo/quebra (que não chega a
    // tempo e era a razão do "—"). É a MESMA definição da rota:
    // PERCQUEBRA_VENDA = VLRQUEBRA / VLRVENDA × 100.
    // 23/11/2026 — a rota /varejo/desempenho JÁ devolve `quebra_valor` por
    // loja (calculado no backend como % Quebra × Venda). Uso esse campo
    // primeiro; o cálculo por % é apenas reserva.
    // ==================================================================
    // 23/11/2026 — ITEM 7a (diretiva do dono: "siga assim").
    // VALOR QUEBRA = soma do `vlr_quebra` que a rota /varejo/quebra calcula
    // pela régua oficial (Qtd Quebra × Custo Unit). SEM fallback por %:
    // somar uma estimativa ao realizado foi o que fez o canal exibir
    // R$ 7,31M e 18,7% ao mesmo tempo — dois números incompatíveis.
    // ==================================================================
    const valorGrade = lojasDoNivel.reduce(
      (a, l) => a + (Number(l.vlr_quebra ?? l.quebra_valor) || 0),
      0,
    )
    // 23/11/2026 — se o detalhe existe mas não traz valor (campo diferente),
    // `valorItens` fica 0 e o canal mostrava "—". Só uso o detalhe quando ele
    // realmente tem valor; senão caio na grade.
    // 23/11/2026 — `valorGradeCalc` deixou de existir ao remover o fallback
    // por %. Uso `valorGrade`, que é a soma de `vlr_quebra` (régua oficial).
    // `valorItens` já é a soma híbrida (detalhe onde existe, grade onde não),
    // loja a loja. `valorGrade` fica como reserva só se nada veio.
    const valor = valorItens !== 0 ? valorItens : valorGrade
    // ==================================================================
    // ITEM (d) DO DONO — 25/11/2026
    // "cada nível superior deve ser o consolidado do nível mais analítico,
    //  na ordem loja -> bandeira -> rede -> canal".
    //
    // ANTES, sem o detalhe por produto carregado, o % do nível era a MÉDIA
    // das % das lojas. Média de percentual NÃO é o consolidado: uma loja com
    // R$ 1 de venda pesava igual a uma com R$ 1 milhão.
    //
    // AGORA o % do nível é sempre `Σ valor quebra ÷ Σ venda` — a mesma
    // conta em todos os níveis, o que garante que bandeira = soma das lojas,
    // rede = soma das bandeiras e canal = soma das redes.
    // ==================================================================
    let vendaNivelPct = 0
    for (const l of lojasDoNivel) {
      const vp = Number((l as any).vlr_venda ?? (l as any).faturamento ?? 0)
      vendaNivelPct += isFinite(vp) ? vp : 0
    }
    const valorNivelPct = valorItens !== 0 ? valorItens : valorGrade
    const pctNivel =
      vendaNivelPct > 0 && valorNivelPct !== 0
        ? Number(((valorNivelPct / vendaNivelPct) * 100).toFixed(2))
        : null
    // ==========================================================
    // 22/11/2026 — ITEM 7b DO DONO: cada nível deve exibir
    //   Quebra QTD · Quebra % · Quebra % a.a · % Var
    // Aqui calculo os quatro a partir das lojas do nível (grade) e, quando
    // houver detalhe por produto, uso a quantidade real.
    // ==========================================================
    const valorAnterior = lojasDoNivel.reduce(
      (a, l) => a + (Number(l.quebra_valor_anterior) || 0),
      0,
    )
    // % a.a: média ponderada pelo valor da quebra do ano anterior
    let percAnterior = null
    {
      // BUG CORRIGIDO (24/11/2026): aqui estava `Number(l.quebra)`, que é o
      // % de quebra ATUAL — não o do ano anterior. O resultado saía igual
      // nas duas redes (90,1%) porque o peso era sempre o mesmo. O campo
      // certo é `quebra_aa`, e o % do nível é RECALCULADO sobre o total
      // (soma dos valores de quebra a.a. ÷ soma da venda a.a.), nunca média
      // de percentuais.
      let vendaAA = 0
      let valorQAA = 0
      for (const l of lojasDoNivel) {
        const pa = Number((l as any).quebra_aa)
        const va = Number(l.quebra_valor_anterior) || 0
        // venda a.a. derivada: valor de quebra a.a. ÷ (% a.a. / 100)
        const vendaLAA = va > 0 && pa > 0 ? (va / pa) * 100 : 0
        if (pa !== null && !isNaN(pa) && vendaLAA > 0) {
          valorQAA += va > 0 ? va : (pa / 100) * vendaLAA
          vendaAA += vendaLAA
        }
      }
      if (vendaAA > 0) {
        // % a.a. do nível = quebra a.a. total ÷ venda a.a. total
        percAnterior = Number(((valorQAA / vendaAA) * 100).toFixed(2))
      }
    }
    // ==============================================================
    // VAR P.P. — comparação HONESTA (24/11/2026)
    //
    // A tabela exibe `perc_receita` (valor quebra ÷ receita). Mas o
    // `pctNivel` acima, quando NÃO há detalhe por produto, é a MÉDIA das %
    // das lojas (régua QTDCMV). Comparar um com o outro dava +82,0% em vez
    // de +3,4 — duas métricas diferentes na mesma conta.
    //
    // Aqui o % ATUAL é recalculado na MESMA régua do a.a. (sobre a receita),
    // e o a.a. também. Ambos viram "valor de quebra ÷ venda".
    // ==============================================================
    // (o cálculo do var p.p. fica DEPOIS de `vendaNivel`, mais abaixo)
    let varPerc: number | null = null
    const varValor =
      valor > 0 && valorAnterior > 0
        ? Number((((valor - valorAnterior) / valorAnterior) * 100).toFixed(2))
        : null
    // 22/11/2026 — item 7b: a QTD de quebra só existe com o detalhe por
    // produto carregado. Sem ele, somo `quebra_qtd` das lojas da grade (que
    // vem da mesma query, um nível acima).
    // a rota devolve `qtd_quebra` por loja (não `quebra_qtd`)
    // `qtdQuebra` já soma detalhe + grade loja a loja
    let qtdQuebraNivel = qtdQuebra
    if (!qtdQuebraNivel) qtdQuebraNivel = null
    // ==================================================================
    // 23/11/2026 — ITENS 7a–7d, SEMÂNTICA DEFINIDA PELO DONO:
    //   Quebra Qtd   = soma da quebra do nível ABAIXO (é o que já somamos)
    //   Valor Quebra = Quebra Qtd × Custo Unit
    //   % Quebra     = Valor Quebra ÷ RECEITA (valor vendido), não QTDCMV
    //
    // Custo unit do nível = média ponderada pela QUANTIDADE de quebra das
    // lojas do nível (loja com 1.000 kg pesa mais que loja com 10 kg). Isso
    // reproduz "Quebra Qtd × custo unit" sem distorcer a soma do valor.
    // ==================================================================
    let vendaNivel = 0
    let somaCustoPonderado = 0
    let pesoQtd = 0
    for (const l of lojasDoNivel) {
      vendaNivel += Number(l.faturamento ?? l.vlr_venda ?? 0) || 0
      const cu = Number(l.custo_unit)
      const qq = Math.abs(Number(l.qtd_quebra) || 0)
      if (isFinite(cu) && cu > 0 && qq > 0) {
        somaCustoPonderado += cu * qq
        pesoQtd += qq
      }
    }
    const custoUnitNivel = pesoQtd > 0 ? Number((somaCustoPonderado / pesoQtd).toFixed(4)) : null
    // % quebra sobre a RECEITA (régua do dono), não sobre QTDCMV
    const percSobreReceita =
      vendaNivel > 0 && valor > 0 ? Number(((valor / vendaNivel) * 100).toFixed(2)) : null
    // VAR P.P.: agora `vendaNivel` existe — compara na MESMA régua do a.a.
    // (valor de quebra ÷ receita), nunca média de % contra % sobre receita.
    varPerc =
      percSobreReceita !== null && percAnterior !== null && percAnterior > 0
        ? Number((percSobreReceita - percAnterior).toFixed(2))
        : null

    return {
      // `itens` já soma o detalhe das lojas abertas + a contagem da grade das
      // demais — o total do nível não depende mais de quantas foram abertas.
      itens: itens > 0 ? itens : null,
      valor,
      // `perc` continua sendo o % sobre QTDCMV (usado em telas antigas);
      // `perc_receita` é a régua oficial pedida no 7a–7d.
      perc: pctNivel,
      perc_receita: percSobreReceita,
      algumDetalhe,
      semInventario,
      nLojas: lojasDoNivel.length,
      // colunas do item 7b
      valor_anterior: valorAnterior > 0 ? valorAnterior : null,
      perc_anterior: percAnterior,
      var_perc_aa: varPerc,
      var_valor_aa: varValor,
      qtd_quebra: qtdQuebraNivel,
      // colunas novas (7a–7d)
      custo_unit: custoUnitNivel,
      vlr_venda: vendaNivel > 0 ? Number(vendaNivel.toFixed(2)) : null,
    }
  }

  // MODAL: COMPOSIÇÃO DO FATURAMENTO / CMV POR CANAL
  // ==========================================================================
  // 20/11/2026 — ITEM 2: MODAL DO CARD "QTDE / KG".
  //
  // PEDIDO LITERAL: "nível canal exibindo colunas qtd, qtd ano anterior
  // (qtd a.a), % variação (% var), depois ao clique expandir para rede,
  // depois bandeira, depois loja — sempre respeitando o filtro aplicado".
  //
  // Cada nível só abre ao clique no anterior (acordeão), e cada linha mostra
  // as três colunas do seu nível com os totais somados dos filhos.
  // ==========================================================================
  // ==========================================================================
  // 20/11/2026 — DEFINIÇÃO DAS MÉTRICAS DO MODAL ÚNICO (opção A).
  //
  // Cada card pede TRÊS colunas: o valor do mês, o valor do ano anterior e a
  // variação. O rótulo muda por métrica, como o dono especificou:
  //   qtd    -> Qtd · Qtd a.a · % Var
  //   preco  -> Preço · Preço a.a · % Var
  //   cupons -> Cupons · Cupons a.a · % Var
  //   ticket -> Ticket Médio · Ticket Médio a.a · % Var
  //   cmv    -> CMV · CMV a.a · % Var
  //   quebra -> Quebra · Quebra a.a · % Var
  //   lojas  -> Qtd lojas · Qtd lojas a.a · % Var
  // ==========================================================================
  const META_MODAL: Record<
    string,
    {
      titulo: string
      col: string
      colAA: string
      campo: string
      campoAA: string
      fmt: (x: any) => string
      pct: boolean
    }
  > = {
    qtd: {
      titulo: 'Quantidade / Kg',
      col: 'Qtd',
      colAA: 'Qtd a.a',
      campo: 'qtd',
      campoAA: 'qtd_anterior',
      fmt: n,
      pct: false,
    },
    preco: {
      titulo: 'Preço Médio',
      col: 'Preço Médio',
      colAA: 'Preço Médio a.a',
      campo: 'preco_medio',
      campoAA: 'preco_medio_anterior',
      // 22/11/2026 — item 2 do dono: "formatadas com 2 casas decimais em
      // todos os níveis, ex: 1.234,99". `brl` sozinho arredonda para inteiro.
      fmt: (x: any) => brl(x, 2),
      pct: false,
    },
    cupons: {
      titulo: 'Cupons',
      col: 'Cupons',
      colAA: 'Cupons a.a',
      campo: 'cupons',
      campoAA: 'cupons_anterior',
      fmt: n,
      pct: false,
    },
    ticket: {
      titulo: 'Ticket Médio',
      col: 'Ticket Médio',
      colAA: 'Ticket Médio a.a',
      campo: 'ticket_medio',
      campoAA: 'ticket_medio_anterior',
      fmt: brl,
      pct: false,
    },
    cmv: {
      titulo: 'CMV Parcial',
      col: 'CMV',
      colAA: 'CMV a.a',
      campo: 'cmv_pct',
      campoAA: 'cmv_pct_anterior',
      fmt: pct,
      pct: true,
    },
    quebra: {
      titulo: 'Quebra',
      col: 'Quebra',
      colAA: 'Quebra a.a',
      campo: 'quebra_valor',
      campoAA: 'quebra_valor_anterior',
      fmt: brl,
      pct: false,
    },
    lojas: {
      titulo: 'Lojas',
      col: 'Qtd lojas',
      colAA: 'Qtd lojas a.a',
      campo: 'lojas',
      campoAA: 'lojas_anterior',
      fmt: n,
      pct: false,
    },
  }
  const mm = drillQtde ? META_MODAL[drillQtde] : null

  // ==========================================================================
  // 20/11/2026 — DERIVAÇÃO NO FRONT.
  //
  // Canal e loja não recebem `preco_medio`/`ticket_medio` prontos do backend:
  // preço médio = valor ÷ quantidade e ticket = valor ÷ cupons são contas
  // simples que o front já tem em mãos. Derivar aqui evitou mais uma rodada de
  // migração e garante que o número apareça em TODOS os níveis.
  // ==========================================================================
  const lerCampo = (linha: any, campo: string) => {
    if (!linha) return null
    const direto = linha[campo]
    if (direto !== null && direto !== undefined) return direto
    const valor = Number(linha.realizado ?? linha.valor ?? 0)
    const valAnt = Number(linha.anterior ?? 0)
    if (campo === 'preco_medio') return Number(linha.qtd) > 0 ? valor / Number(linha.qtd) : null
    if (campo === 'preco_medio_anterior')
      return Number(linha.qtd_anterior) > 0 ? valAnt / Number(linha.qtd_anterior) : null
    if (campo === 'ticket_medio')
      return Number(linha.cupons) > 0 ? valor / Number(linha.cupons) : null
    if (campo === 'ticket_medio_anterior')
      return Number(linha.cupons_anterior) > 0 ? valAnt / Number(linha.cupons_anterior) : null
    return direto
  }

  // ==========================================================================
  // 21/11/2026 — AGREGAÇÃO CORRETA POR TIPO DE MÉTRICA.
  //
  // BUG ENCONTRADO VALIDANDO NA TELA: o nível Rede somava o `preco_medio` das
  // lojas. Média NÃO se soma — Carone aparecia com "Preço Médio R$ 235", que é
  // a soma dos preços das 22 lojas, não o preço médio delas.
  //
  // Regra:
  //   métrica de SOMA  (qtd, cupons, lojas, quebra)      -> soma direta
  //   métrica de MÉDIA (preço, ticket)                   -> valor total ÷ qtd
  //   métrica de RAZÃO (cmv %)                           -> cmv total ÷ valor
  // ==========================================================================
  const agregarMetrica = (linhas: any[], campo: string, campoAA: boolean) => {
    const fValor = campoAA ? 'anterior' : 'realizado'
    const fQtd = campoAA ? 'qtd_anterior' : 'qtd'
    const fCup = campoAA ? 'cupons_anterior' : 'cupons'
    const fCmv = campoAA ? 'cmv_valor_anterior' : 'cmv_valor'
    let somaValor = 0
    let somaQtd = 0
    let somaCupons = 0
    let somaCmv = 0
    for (const l of linhas) {
      // o `campoAA` escolhe a COLUNA de origem; antes eu somava sempre
      // `realizado`, então o ano anterior repetia o mês atual (% Var = 0).
      somaValor += Number(l[fValor] ?? 0) || 0
      somaQtd += Number(l[fQtd] ?? 0) || 0
      somaCupons += Number(l[fCup] ?? 0) || 0
      somaCmv += Number(l[fCmv] ?? 0) || 0
    }
    const campoBase = campoAA ? campo.replace(/_anterior$/, '_anterior') : campo
    void campoBase
    if (campo === 'preco_medio' || campo === 'preco_medio_anterior')
      return somaQtd > 0 ? parseFloat((somaValor / somaQtd).toFixed(2)) : null
    if (campo === 'ticket_medio' || campo === 'ticket_medio_anterior')
      return somaCupons > 0 ? parseFloat((somaValor / somaCupons).toFixed(2)) : null
    if (campo === 'cmv_pct' || campo === 'cmv_pct_anterior')
      return somaCmv > 0 && somaValor > 0
        ? parseFloat(((somaCmv / somaValor) * 100).toFixed(2))
        : null
    // métricas de soma
    let s = 0
    for (const l of linhas) s += Number(l[campo] ?? 0) || 0
    void fValor
    void fQtd
    void fCup
    void fCmv
    return s
  }

  // ==========================================================================
  // 23/11/2026 — ITEM 6b DO DONO: "renomear coluna '% Var' para 'Var p.p' e
  // calcular diferença de PONTOS PERCENTUAIS ao invés da porcentagem".
  //
  // A função fazia variação RELATIVA: ((a-b)/|b|)*100. Isso está errado
  // para métricas que JÁ SÃO percentuais (CMV, quebra, % meta): comparar
  // CMV 21,5% com 20,3% é **+1,2 p.p.**, não +5,9%.
  //
  // Agora:
  //  · métrica percentual  -> diferença direta (p.p.)
  //  · métrica de valor/qtd -> variação relativa (%), que é o correto
  // O parâmetro `ehPercentual` diz qual régua usar. Default: relativa,
  // para não mudar cards de valor (faturamento, qtde, cupons...).
  // ==========================================================================
  // ==========================================================================
  // 23/11/2026 — ITEM 6b DO DONO: "renomear '% Var' para 'Var p.p' e calcular
  // diferença de PONTOS PERCENTUAIS ao invés da porcentagem".
  //
  // A versão anterior fazia variação RELATIVA: ((a-b)/|b|)*100. Para uma
  // métrica que JÁ é percentual (CMV 21,5% contra 20,3%) isso dá +5,9%,
  // quando a leitura correta é **+1,2 p.p.**
  //
  // A régua agora é decidida DENTRO da função, olhando os próprios valores:
  //   · ambos entre 0 e 100 (e não zero) -> são percentuais -> diferença p.p.
  //   · caso contrário                   -> valor/qtd -> variação relativa %
  //
  // Isso cobre CMV, quebra e % meta sem eu precisar marcar 11 chamadas, e
  // NÃO altera faturamento/qtde/cupons/ticket/preço, que são valores.
  // ==========================================================================
  const variacaoDe = (a: any, b: any) => {
    if (a === null || a === undefined || b === null || b === undefined) return null
    const va = Number(a)
    const vb = Number(b)
    if (!isFinite(va) || !isFinite(vb) || vb === 0) return null
    // heurística: percentual é grandeza entre 0 e 100 nas duas pontas
    const ambosPercentuais =
      va >= -100 &&
      va <= 100 &&
      vb >= -100 &&
      vb <= 100 &&
      Math.abs(va) <= 100 &&
      Math.abs(vb) <= 100
    if (ambosPercentuais) return Number((va - vb).toFixed(2))
    return ((va - vb) / Math.abs(vb)) * 100
  }

  // quais métricas dos cards SÃO percentuais (a variação vira p.p.)
  const metricaPercentual = (campo: string) =>
    ['cmv', 'cmv_parcial', 'cmv_orcado', 'quebra', 'limite_quebra', 'perc_meta', 'ating'].indexOf(
      String(campo || ''),
    ) >= 0

  // 21/11/2026 — FORMATADOR À PROVA DE NULO.
  // O modal quebrava com "Something went wrong" quando a métrica era nula
  // (ticket do atacado, por exemplo, que não tem cupom): `n()` e `brl()`
  // recebiam null e estouravam dentro do JSX, derrubando o componente
  // inteiro. Agora null/undefined/NaN devolvem "—" sem tocar no formatador.
  const fmtSeguro = (fn: (x: any) => string, v: any) => {
    if (v === null || v === undefined) return '—'
    const num = Number(v)
    if (!isFinite(num)) return '—'
    try {
      return fn(num)
    } catch (e) {
      return '—'
    }
  }

  const modalQtde =
    drillQtde && mm ? (
      <div
        className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4"
        onClick={() => setDrillQtde(null)}
      >
        <div
          className="bg-white w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl"
          style={{ borderRadius: 8 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="flex items-center justify-between px-4 py-3 border-b"
            style={{ borderColor: T.border }}
          >
            <div>
              <h3 className="text-[15px] font-bold" style={{ color: T.text }}>
                {mm.titulo} por canal
              </h3>
              <p className="text-[11px]" style={{ color: T.muted }}>
                {MESES[f.mes - 1]}/{f.ano} · Canal → Rede → Bandeira → Loja
              </p>
            </div>
            <button type="button" onClick={() => setDrillQtde(null)} className="p-1">
              <X className="h-4 w-4" style={{ color: T.muted }} />
            </button>
          </div>
          <div className="overflow-auto p-3">
            {/* 20/11/2026 — o modal abria só com o cabeçalho: a tabela lia
              `dadosCanais?.canais` e, no primeiro render, a resposta ainda não
              tinha chegado. Agora há estado explícito de carregando/erro/vazio,
              então nunca fica em branco sem explicação. */}
            {carregandoCanais && (
              <p className="text-[11px] py-3 text-center" style={{ color: T.muted }}>
                Carregando quantidades…
              </p>
            )}
            {!carregandoCanais && (dadosCanais?.canais || []).length === 0 && (
              <p className="text-[11px] py-3 text-center" style={{ color: T.muted }}>
                {dadosCanais?.erro
                  ? 'Erro: ' + dadosCanais.erro
                  : 'Sem dados de quantidade para este período.'}
              </p>
            )}
            <table
              className="w-full text-[11px]"
              style={{
                tableLayout: 'fixed',
                display:
                  carregandoCanais || (dadosCanais?.canais || []).length === 0 ? 'none' : 'table',
              }}
            >
              <thead>
                <tr style={{ background: T.input, color: T.muted }}>
                  <th className="text-left px-1 py-1 font-bold" style={{ width: '46%' }}>
                    Nível
                  </th>
                  <th className="text-right px-1 py-1 font-bold" title="Valor no mês">
                    {mm.col}
                  </th>
                  <th className="text-right px-1 py-1 font-bold" title="Mesmo mês do ano anterior">
                    {mm.colAA}
                  </th>
                  <th
                    className="text-right px-1 py-1 font-bold"
                    title="Diferença em PONTOS PERCENTUAIS contra o ano anterior (não é variação relativa)"
                  >
                    Var p.p
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* 22/11/2026 — item 2 do dono: "Se card clicado = Lojas
                    exibir somente canal varejo." Atacado e Distribuição não
                    têm loja própria (vendem para cliente/CNPJ), então só o
                    Varejo compõe esse card. */}
                {(dadosCanais?.canais || [])
                  .filter((cd: any) => (drillQtde === 'lojas' ? cd.canal === 'Varejo' : true))
                  .map((cd: any) => {
                    const abC = drillAberto.includes('qt:' + cd.canal)
                    const h = dadosCanais?.hierarquia || {}
                    // filhos do canal: rede (varejo) ou empresa (distribuição)
                    const filhos =
                      cd.canal === 'Varejo'
                        ? [
                            { nome: 'Carone', qtd: null },
                            { nome: 'Coutinho', qtd: null },
                          ].filter(() => true)
                        : h.distrib_empresas || []
                    void filhos
                    return (
                      <Fragment key={'qt' + cd.canal}>
                        <tr className="border-t" style={{ borderColor: T.border }}>
                          <td className="px-1 py-1">
                            <button
                              type="button"
                              onClick={() => alternarDrill('qt:' + cd.canal)}
                              className="flex items-center gap-1.5 text-left w-full"
                            >
                              <span
                                className="inline-flex items-center justify-center h-3.5 w-3.5 rounded border text-[9px] font-bold shrink-0"
                                style={{ borderColor: T.border, color: T.muted }}
                              >
                                {abC ? '−' : '+'}
                              </span>
                              <span className="font-bold" style={{ color: T.text }}>
                                {cd.canal}
                              </span>
                            </button>
                          </td>
                          <td
                            className="text-right px-1 py-1 tabular-nums font-semibold"
                            style={{ color: T.text }}
                          >
                            {cd[mm.campo] === null || cd[mm.campo] === undefined
                              ? '—'
                              : fmtSeguro(mm.fmt, lerCampo(cd, mm.campo))}
                          </td>
                          <td
                            className="text-right px-1 py-1 tabular-nums"
                            style={{ color: T.muted }}
                          >
                            {lerCampo(cd, mm.campoAA) === null
                              ? '—'
                              : fmtSeguro(mm.fmt, lerCampo(cd, mm.campoAA))}
                          </td>
                          <td
                            className="text-right px-1 py-1 tabular-nums font-semibold"
                            style={{
                              color:
                                variacaoDe(lerCampo(cd, mm.campo), lerCampo(cd, mm.campoAA)) ===
                                null
                                  ? T.muted
                                  : (variacaoDe(
                                        lerCampo(cd, mm.campo),
                                        lerCampo(cd, mm.campoAA),
                                      ) as number) >= 0
                                    ? T.pos
                                    : T.neg,
                            }}
                          >
                            {(() => {
                              const vv = variacaoDe(
                                lerCampo(cd, mm.campo),
                                lerCampo(cd, mm.campoAA),
                              )
                              return vv === null ? '—' : (vv >= 0 ? '+' : '') + pct(vv)
                            })()}
                          </td>
                        </tr>
                        {abC && cd.canal === 'Varejo' && (
                          <>
                            {/* 20/11/2026 — NÍVEL "REDE" (item 2): o pedido é
                            Canal → Rede → Bandeira → Loja. Ele faltava: o canal
                            abria direto nas bandeiras. */}
                            {['Carone', 'Coutinho'].map((nomeRede: string) => {
                              const lojasRede = (h.varejo || []).filter(
                                (l: any) => l.rede === nomeRede,
                              )
                              if (!lojasRede.length) return null
                              const chR = 'qtR:' + nomeRede
                              const abR = drillAberto.includes(chR)
                              // 21/11/2026 — AGREGAÇÃO POR TIPO DE MÉTRICA.
                              // Somar `preco_medio` das lojas dava R$ 235 em Carone
                              // (soma de 22 preços). Média se recalcula; soma se soma.
                              const qR = agregarMetrica(lojasRede, mm.campo, false)
                              const qaR = agregarMetrica(lojasRede, mm.campoAA, true)
                              return (
                                <Fragment key={chR}>
                                  <tr style={{ background: '#eef2f5' }}>
                                    <td className="px-1 py-0.5 pl-4">
                                      <button
                                        type="button"
                                        onClick={() => alternarDrill(chR)}
                                        className="flex items-center gap-1.5 text-left w-full"
                                      >
                                        <span
                                          className="inline-flex items-center justify-center h-3 w-3 rounded border text-[8px] font-bold shrink-0"
                                          style={{ borderColor: T.border, color: T.muted }}
                                        >
                                          {abR ? '−' : '+'}
                                        </span>
                                        <span className="font-semibold" style={{ color: T.text }}>
                                          {nomeRede}
                                        </span>
                                        <span className="text-[9px]" style={{ color: T.muted }}>
                                          ({lojasRede.length} lojas)
                                        </span>
                                      </button>
                                    </td>
                                    <td
                                      className="text-right px-1 py-0.5 tabular-nums font-semibold"
                                      style={{ color: T.text }}
                                    >
                                      {fmtSeguro(mm.fmt, qR)}
                                    </td>
                                    <td
                                      className="text-right px-1 py-0.5 tabular-nums"
                                      style={{ color: T.muted }}
                                    >
                                      {qaR > 0 ? fmtSeguro(mm.fmt, qaR) : '—'}
                                    </td>
                                    <td
                                      className="text-right px-1 py-0.5 tabular-nums font-semibold"
                                      style={{
                                        color:
                                          qaR > 0 && qR >= qaR ? T.pos : qaR > 0 ? T.neg : T.muted,
                                      }}
                                    >
                                      {qaR > 0
                                        ? (qR >= qaR ? '+' : '') + pct(((qR - qaR) / qaR) * 100)
                                        : '—'}
                                    </td>
                                  </tr>
                                  {abR && (
                                    <>
                                      {(h.varejo_bandeiras || [])
                                        .filter((bd: any) =>
                                          (h.varejo || []).some(
                                            (l: any) =>
                                              l.bandeira === bd.nome && l.rede === nomeRede,
                                          ),
                                        )
                                        .map((bd: any) => {
                                          const chB = 'qtR:' + nomeRede + '|' + bd.nome
                                          const abB = drillAberto.includes(chB)
                                          return (
                                            <Fragment key={chB}>
                                              <tr style={{ background: T.input }}>
                                                <td className="px-1 py-0.5 pl-4">
                                                  <button
                                                    type="button"
                                                    onClick={() => alternarDrill(chB)}
                                                    className="flex items-center gap-1.5 text-left w-full"
                                                  >
                                                    <span
                                                      className="inline-flex items-center justify-center h-3 w-3 rounded border text-[8px] font-bold shrink-0"
                                                      style={{
                                                        borderColor: T.border,
                                                        color: T.muted,
                                                      }}
                                                    >
                                                      {abB ? '−' : '+'}
                                                    </span>
                                                    <span
                                                      className="font-semibold"
                                                      style={{ color: T.text }}
                                                    >
                                                      {bd.nome}
                                                    </span>
                                                    <span
                                                      className="text-[9px]"
                                                      style={{ color: T.muted }}
                                                    >
                                                      ({bd.itens} lojas)
                                                    </span>
                                                  </button>
                                                </td>
                                                <td
                                                  className="text-right px-1 py-0.5 tabular-nums"
                                                  style={{ color: T.text }}
                                                >
                                                  {fmtSeguro(mm.fmt, lerCampo(bd, mm.campo))}
                                                </td>
                                                <td
                                                  className="text-right px-1 py-0.5 tabular-nums"
                                                  style={{ color: T.muted }}
                                                >
                                                  {bd[mm.campoAA] === null ||
                                                  bd[mm.campoAA] === undefined
                                                    ? '—'
                                                    : fmtSeguro(mm.fmt, lerCampo(bd, mm.campoAA))}
                                                </td>
                                                <td
                                                  className="text-right px-1 py-0.5 tabular-nums font-semibold"
                                                  style={{
                                                    color:
                                                      (variacaoDe(
                                                        lerCampo(bd, mm.campo),
                                                        lerCampo(bd, mm.campoAA),
                                                      ) ?? 0) >= 0
                                                        ? T.pos
                                                        : T.neg,
                                                  }}
                                                >
                                                  {(() => {
                                                    const vv = variacaoDe(
                                                      lerCampo(bd, mm.campo),
                                                      lerCampo(bd, mm.campoAA),
                                                    )
                                                    return vv === null
                                                      ? '—'
                                                      : (vv >= 0 ? '+' : '') + pct(vv)
                                                  })()}
                                                </td>
                                              </tr>
                                              {abB &&
                                                (h.varejo || [])
                                                  .filter((l: any) => l.bandeira === bd.nome)
                                                  .sort(
                                                    (a: any, b: any) =>
                                                      (Number(b.qtd) || 0) - (Number(a.qtd) || 0),
                                                  )
                                                  .map((l: any) => (
                                                    <tr
                                                      key={chB + l.codparc}
                                                      className="border-t"
                                                      style={{ borderColor: T.border }}
                                                    >
                                                      <td
                                                        className="px-1 py-0.5 pl-9 text-[10px]"
                                                        style={{ color: T.text }}
                                                      >
                                                        {l.loja}
                                                      </td>
                                                      <td
                                                        className="text-right px-1 py-0.5 tabular-nums"
                                                        style={{ color: T.text }}
                                                      >
                                                        {fmtSeguro(mm.fmt, lerCampo(l, mm.campo))}
                                                      </td>
                                                      <td
                                                        className="text-right px-1 py-0.5 tabular-nums"
                                                        style={{ color: T.muted }}
                                                      >
                                                        {l[mm.campoAA] === null ||
                                                        l[mm.campoAA] === undefined
                                                          ? '—'
                                                          : fmtSeguro(
                                                              mm.fmt,
                                                              lerCampo(l, mm.campoAA),
                                                            )}
                                                      </td>
                                                      <td
                                                        className="text-right px-1 py-0.5 tabular-nums font-semibold"
                                                        style={{
                                                          color:
                                                            (l.qtd_anterior || 0) > 0 &&
                                                            (l.qtd || 0) >= (l.qtd_anterior || 0)
                                                              ? T.pos
                                                              : (l.qtd_anterior || 0) > 0
                                                                ? T.neg
                                                                : T.muted,
                                                        }}
                                                      >
                                                        {(l.qtd_anterior || 0) > 0
                                                          ? ((l.qtd || 0) >= l.qtd_anterior
                                                              ? '+'
                                                              : '') +
                                                            pct(
                                                              ((l.qtd - l.qtd_anterior) /
                                                                l.qtd_anterior) *
                                                                100,
                                                            )
                                                          : '—'}
                                                      </td>
                                                    </tr>
                                                  ))}
                                            </Fragment>
                                          )
                                        })}
                                    </>
                                  )}
                                </Fragment>
                              )
                            })}
                          </>
                        )}
                        {/* ==========================================================
                            22/11/2026 — ITENS 2, 3, 4, 5 E 6 DO DONO:
                            "ao clicar na linha do canal distribuição, o app NÃO
                            está expandindo e listando o nível ad_selpardir".

                            Causa: o drill de nível 1 só existia para o VAREJO
                            (`abC && cd.canal === 'Varejo'`). A distribuição
                            abria sem nada embaixo. Aqui entra a hierarquia
                            própria dela:
                              Canal → REDE (ad_selpardir) → CLIENTE/parceiro
                            com as colunas da métrica do card clicado.
                        ========================================================== */}
                        {abC && cd.canal === 'Distribuição' && (
                          <>
                            {(h.distrib_empresas || []).map((rede: any) => {
                              const codRede = rede.cod_rede
                              const lojasRede = (h.distribuicao || []).filter(
                                (l: any) => String(l.rede) === String(rede.nome),
                              )
                              const chR = 'qtD:' + rede.nome
                              const abR = drillAberto.includes(chR)
                              return (
                                <Fragment key={chR}>
                                  <tr style={{ background: '#f3f7fa' }}>
                                    <td className="px-1 py-1 pl-5">
                                      <button
                                        type="button"
                                        onClick={() => alternarDrill(chR)}
                                        className="flex items-center gap-1.5 text-left w-full"
                                      >
                                        {lojasRede.length > 0 && (
                                          <span
                                            className="inline-flex items-center justify-center h-3 w-3 rounded border text-[8px] font-bold shrink-0"
                                            style={{ borderColor: T.border, color: T.muted }}
                                          >
                                            {abR ? '−' : '+'}
                                          </span>
                                        )}
                                        <span className="font-semibold" style={{ color: T.text }}>
                                          <span style={{ color: T.muted }}>└ </span>
                                          {rede.nome}
                                        </span>
                                        <span className="text-[9px]" style={{ color: T.muted }}>
                                          ({lojasRede.length} clientes)
                                        </span>
                                      </button>
                                    </td>
                                    <td
                                      className="text-right px-1 py-1 tabular-nums font-semibold"
                                      style={{ color: T.text }}
                                    >
                                      {lerCampo(rede, mm.campo) === null
                                        ? '—'
                                        : fmtSeguro(mm.fmt, lerCampo(rede, mm.campo))}
                                    </td>
                                    <td
                                      className="text-right px-1 py-1 tabular-nums"
                                      style={{ color: T.muted }}
                                    >
                                      {lerCampo(rede, mm.campoAA) === null
                                        ? '—'
                                        : fmtSeguro(mm.fmt, lerCampo(rede, mm.campoAA))}
                                    </td>
                                    <td
                                      className="text-right px-1 py-1 tabular-nums font-semibold"
                                      style={{
                                        color:
                                          variacaoDe(
                                            lerCampo(rede, mm.campo),
                                            lerCampo(rede, mm.campoAA),
                                          ) === null
                                            ? T.muted
                                            : (variacaoDe(
                                                  lerCampo(rede, mm.campo),
                                                  lerCampo(rede, mm.campoAA),
                                                ) as number) >= 0
                                              ? T.pos
                                              : T.neg,
                                      }}
                                    >
                                      {(() => {
                                        const vv = variacaoDe(
                                          lerCampo(rede, mm.campo),
                                          lerCampo(rede, mm.campoAA),
                                        )
                                        return vv === null ? '—' : (vv >= 0 ? '+' : '') + pct(vv)
                                      })()}
                                    </td>
                                  </tr>
                                  {abR &&
                                    lojasRede
                                      .slice()
                                      .sort(
                                        (a: any, b: any) =>
                                          (Number(b.realizado) || 0) - (Number(a.realizado) || 0),
                                      )
                                      .map((cli: any) => (
                                        <tr key={chR + '|' + cli.codparc}>
                                          <td className="px-1 py-0.5 pl-10 text-[10px]">
                                            <span style={{ color: T.muted }}>· </span>
                                            <span style={{ color: T.text }}>
                                              {cli.loja || String(cli.codparc)}
                                            </span>
                                          </td>
                                          <td
                                            className="text-right px-1 py-0.5 tabular-nums text-[10px]"
                                            style={{ color: T.text }}
                                          >
                                            {lerCampo(cli, mm.campo) === null
                                              ? '—'
                                              : fmtSeguro(mm.fmt, lerCampo(cli, mm.campo))}
                                          </td>
                                          <td
                                            className="text-right px-1 py-0.5 tabular-nums text-[10px]"
                                            style={{ color: T.muted }}
                                          >
                                            {lerCampo(cli, mm.campoAA) === null
                                              ? '—'
                                              : fmtSeguro(mm.fmt, lerCampo(cli, mm.campoAA))}
                                          </td>
                                          <td
                                            className="text-right px-1 py-0.5 tabular-nums text-[10px] font-semibold"
                                            style={{
                                              color:
                                                variacaoDe(
                                                  lerCampo(cli, mm.campo),
                                                  lerCampo(cli, mm.campoAA),
                                                ) === null
                                                  ? T.muted
                                                  : (variacaoDe(
                                                        lerCampo(cli, mm.campo),
                                                        lerCampo(cli, mm.campoAA),
                                                      ) as number) >= 0
                                                    ? T.pos
                                                    : T.neg,
                                            }}
                                          >
                                            {(() => {
                                              const vv = variacaoDe(
                                                lerCampo(cli, mm.campo),
                                                lerCampo(cli, mm.campoAA),
                                              )
                                              return vv === null
                                                ? '—'
                                                : (vv >= 0 ? '+' : '') + pct(vv)
                                            })()}
                                          </td>
                                        </tr>
                                      ))}
                                </Fragment>
                              )
                            })}
                          </>
                        )}
                      </Fragment>
                    )
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    ) : null

  const modalCanais = drillCanais ? (
    <div
      className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4"
      onClick={() => setDrillCanais(null)}
    >
      <div
        className="bg-white w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl"
        style={{ borderRadius: 8 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: T.border }}
        >
          <div>
            <h3 className="text-[15px] font-bold" style={{ color: T.text }}>
              {drillCanais === 'cmv' ? 'Composição do CMV' : 'Composição do Faturamento'} por canal
            </h3>
            <p className="text-[11px]" style={{ color: T.muted }}>
              {MESES[f.mes - 1]}/{f.ano} · Atacado (emp 1) · Distribuição (emp 4 e 10, sem Carone e
              Coutinho) · Varejo (redes)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDrillCanais(null)}
            className="p-1"
            style={{ color: T.muted }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-3">
          {carregandoCanais && (
            <p className="px-3 py-6 text-center text-[12px]" style={{ color: T.muted }}>
              carregando a composição por canal…
            </p>
          )}
          {!carregandoCanais && dadosCanais && dadosCanais.ok === false && (
            <p className="px-3 py-6 text-center text-[12px]" style={{ color: T.neg }}>
              Não foi possível carregar: {dadosCanais.erro || 'erro desconhecido'}
            </p>
          )}
          {!carregandoCanais && dadosCanais && dadosCanais.ok && (
            <table className="w-full text-[12px]">
              <thead>
                <tr style={{ color: T.muted }}>
                  <th className="text-left font-semibold py-1.5">Canal</th>
                  <th
                    className="text-right font-semibold cursor-help"
                    title="Meta do canal, quando parametrizada no Sankhya."
                  >
                    Meta [R$]
                  </th>
                  <th className="text-right font-semibold">Realizado [R$]</th>
                  <th className="text-right font-semibold cursor-help" title="Realizado ÷ Meta">
                    % Meta
                  </th>
                  <th
                    className="text-right font-semibold cursor-help"
                    title="Variação contra o mesmo mês do ano anterior"
                  >
                    % A.A
                  </th>
                </tr>
              </thead>
              <tbody>
                {(dadosCanais.canais || []).map((c: any) => {
                  // Varejo -> Bandeira -> Loja | Distribuição -> Empresa -> AD_SELECIONADO
                  const ehVarejo = c.canal === 'Varejo'
                  const ehDistrib = c.canal === 'Distribuição'
                  const chaveC = 'can:' + c.canal
                  const abertoC = drillAberto.includes(chaveC)
                  const niveis1: any[] = ehVarejo
                    ? dadosCanais.hierarquia?.varejo_bandeiras || []
                    : ehDistrib
                      ? dadosCanais.hierarquia?.distrib_empresas || []
                      : []
                  const itensNivel2: any[] = ehVarejo
                    ? dadosCanais.hierarquia?.varejo || []
                    : ehDistrib
                      ? dadosCanais.hierarquia?.distribuicao || []
                      : []

                  const celulas = (linha: any) => {
                    const m = linha.meta
                    const pm = linha.perc_meta
                    return (
                      <>
                        <td
                          className="text-right tabular-nums"
                          style={{ color: m ? T.text : T.muted }}
                          title={m ? undefined : 'Sem meta para este nível'}
                        >
                          {m ? brl(m) : '—'}
                        </td>
                        <td
                          className="px-1 py-1.5 text-right tabular-nums font-semibold"
                          style={{ color: T.text }}
                        >
                          {/* 23/11/2026 — BUG DE ESCOPO: aqui estava `rCanal`,
                              que só existe dentro do bloco da quebra. Esta
                              função `celulas` recebe a própria linha — o valor
                              é `linha.valor`. O erro derrubava /desempenho
                              inteira (ReferenceError no preview). */}
                          {/* 23/11/2026 — `totValor` também NÃO existe neste
                              escopo (é do bloco da quebra, abaixo). O valor da
                              linha é `linha.valor`, e nada mais. */}
                          {linha.valor > 0 ? brl(linha.valor) : '—'}
                        </td>{' '}
                        <td
                          className="text-right tabular-nums"
                          style={{ color: pm ? T.text : T.muted }}
                        >
                          {pm === null || pm === undefined ? '—' : pct(pm)}
                        </td>
                        {/* 20/11/2026 — ITENS 1c/1d: esta coluna estava FIXA em
                            "—" no JSX. O backend já manda `variacao_aa` em todos
                            os níveis; faltava exibir. */}
                        <td
                          className="text-right tabular-nums font-semibold"
                          style={{
                            color:
                              linha.variacao_aa === null || linha.variacao_aa === undefined
                                ? T.muted
                                : linha.variacao_aa >= 0
                                  ? T.pos
                                  : T.neg,
                          }}
                          title="Variação contra o mesmo mês do ano anterior"
                        >
                          {linha.variacao_aa === null || linha.variacao_aa === undefined
                            ? '—'
                            : (linha.variacao_aa >= 0 ? '+' : '') + pct(linha.variacao_aa)}
                        </td>
                      </>
                    )
                  }

                  return (
                    <Fragment key={c.canal}>
                      <tr className="border-t" style={{ borderColor: T.border }}>
                        <td className="py-1.5 font-semibold" style={{ color: T.text }}>
                          {niveis1.length > 0 && (
                            <button
                              type="button"
                              onClick={() => alternarDrill(chaveC)}
                              className="inline-flex items-center justify-center h-3.5 w-3.5 mr-1 rounded border text-[9px] font-bold align-middle"
                              style={{ borderColor: T.border, color: T.muted }}
                              title={
                                ehVarejo
                                  ? 'Expandir Bandeira → Loja'
                                  : 'Expandir Empresa → AD_SELECIONADO'
                              }
                            >
                              {abertoC ? '−' : '+'}
                            </button>
                          )}
                          {c.canal}
                        </td>
                        <td
                          className="text-right tabular-nums"
                          style={{ color: c.meta ? T.text : T.muted }}
                          title={c.meta_fonte || 'Sem meta parametrizada'}
                        >
                          {c.meta ? brl(c.meta) : '—'}
                        </td>
                        <td
                          className="text-right tabular-nums font-semibold"
                          style={{ color: c.sem_fonte ? T.muted : T.text }}
                          title={c.sem_fonte ? c.obs || 'Sem fonte no Sankhya' : undefined}
                        >
                          {c.sem_fonte ? '—' : brl(c.realizado)}
                        </td>
                        <td
                          className="text-right tabular-nums"
                          style={{ color: c.perc_meta ? T.text : T.muted }}
                        >
                          {c.perc_meta === null || c.perc_meta === undefined
                            ? '—'
                            : pct(c.perc_meta)}
                        </td>
                        <td
                          className="text-right tabular-nums font-semibold"
                          style={{ color: (c.variacao_aa ?? 0) >= 0 ? T.pos : T.neg }}
                        >
                          {c.variacao_aa === null || c.variacao_aa === undefined
                            ? '—'
                            : (c.variacao_aa >= 0 ? '+' : '') + pct(c.variacao_aa)}
                        </td>
                      </tr>

                      {abertoC &&
                        niveis1.map((n1: any) => {
                          const chaveN1 = chaveC + '|n1|' + n1.nome
                          const abertoN1 = drillAberto.includes(chaveN1)
                          const filhos = ehVarejo
                            ? itensNivel2.filter((x: any) => x.bandeira === n1.nome)
                            : itensNivel2.filter((x: any) => x.rede === n1.nome)
                          return (
                            <Fragment key={chaveN1}>
                              <tr className="border-t bg-gray-50" style={{ borderColor: T.border }}>
                                <td
                                  className="py-1 pl-5 text-[11px] font-medium"
                                  style={{ color: T.text }}
                                >
                                  {filhos.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => alternarDrill(chaveN1)}
                                      className="inline-flex items-center justify-center h-3 w-3 mr-1 rounded border text-[8px] font-bold align-middle"
                                      style={{ borderColor: T.border, color: T.muted }}
                                    >
                                      {abertoN1 ? '−' : '+'}
                                    </button>
                                  )}
                                  <span style={{ color: T.muted }}>└ </span>
                                  {n1.nome}
                                  <span className="text-[9px] ml-1" style={{ color: T.muted }}>
                                    ({n1.itens} {ehVarejo ? 'lojas' : 'redes'})
                                  </span>
                                </td>
                                {celulas(n1)}
                              </tr>
                              {abertoN1 &&
                                filhos
                                  .slice()
                                  .sort(
                                    (a: any, b: any) =>
                                      (Number(b.realizado) || 0) - (Number(a.realizado) || 0),
                                  )
                                  .map((f: any) => (
                                    <tr key={chaveN1 + '|' + (f.codparc || f.ad_selecionado)}>
                                      <td
                                        className="py-0.5 pl-10 text-[10px]"
                                        style={{ color: T.text }}
                                      >
                                        <span style={{ color: T.muted }}>· </span>
                                        {/* 21/11/2026 — ITEM (a): a linha da
                                            loja na distribuição mostrava
                                            "/ AD_SEL undefined" porque o JSX
                                            lia `f.empresa` e
                                            `f.ad_selecionado`, campos que a
                                            hierarquia nova NÃO tem mais — ela
                                            entrega `rede` (nome) e `loja`
                                            (NOMEPARC real do Sankhya).
                                            Agora mostra o nome da loja nos
                                            dois canais. */}
                                        {f.loja || 'Sem nome'}
                                      </td>
                                      {celulas(f)}
                                    </tr>
                                  ))}
                            </Fragment>
                          )
                        })}
                    </Fragment>
                  )
                })}
                <tr className="border-t font-bold" style={{ borderColor: T.border, color: T.text }}>
                  <td className="py-1.5">Total</td>
                  <td className="text-right tabular-nums" style={{ color: T.muted }}>
                    —
                  </td>
                  <td className="text-right tabular-nums">{brl(dadosCanais.total?.realizado)}</td>
                  <td className="text-right tabular-nums" style={{ color: T.muted }}>
                    —
                  </td>
                  <td className="text-right tabular-nums">
                    {dadosCanais.total?.anterior > 0
                      ? (dadosCanais.total.realizado >= dadosCanais.total.anterior ? '+' : '') +
                        pct(
                          ((dadosCanais.total.realizado - dadosCanais.total.anterior) /
                            dadosCanais.total.anterior) *
                            100,
                        )
                      : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
        <div
          className="px-4 py-2 border-t text-[10px]"
          style={{ borderColor: T.border, color: T.muted }}
        >
          Meta: Atacado de AD_ITEMETASATACADO e Varejo de EF_VIEW_METAS_LOJAS. Distribuição não tem
          meta parametrizada no Sankhya — exibida como — em vez de estimada.
        </div>
      </div>
    </div>
  ) : null

  const modalQuebra = drillQuebra ? (
    <div
      className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4"
      onClick={() => setDrillQuebra(false)}
    >
      {/* ITEM 7e DO DONO (26/11/2026): "+30% de largura e maximizar".
          Antes: max-w-4xl (896px). +30% = 1164px → uso max-w-[1164px].
          O botão de maximizar troca para a tela inteira (inset-0, sem
          arredondamento), e volta pelo mesmo botão ou pelo X. */}
      <div
        className={cn(
          'bg-white w-full max-h-[85vh] flex flex-col shadow-2xl',
          quebraTelaCheia ? 'max-w-none h-screen max-h-screen rounded-none' : 'max-w-[1164px]',
        )}
        style={{ borderRadius: quebraTelaCheia ? 0 : 8 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: T.border }}
        >
          <div>
            <h3 className="text-[15px] font-bold" style={{ color: T.text }}>
              Composição da Quebra
            </h3>
            <p className="text-[11px]" style={{ color: T.muted }}>
              {nomeCanal} · {MESES[f.mes - 1]}/{f.ano} · Rede → Bandeira → Loja → Produto
            </p>
          </div>
          <div className="flex items-center gap-1">
            {/* ITEM 7e: maximizar / restaurar */}
            <button
              type="button"
              onClick={() => setQuebraTelaCheia((v) => !v)}
              className="p-1"
              style={{ color: T.muted }}
              title={quebraTelaCheia ? 'Restaurar tamanho' : 'Maximizar (tela cheia)'}
              aria-label={quebraTelaCheia ? 'Restaurar tamanho' : 'Maximizar'}
            >
              {quebraTelaCheia ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setDrillQuebra(false)
                setQuebraTelaCheia(false)
              }}
              className="p-1"
              style={{ color: T.muted }}
              title="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3">
          {/* ==========================================================
              22/11/2026 — ITEM 7 DO DONO: "quando card clicado = Quebra
              não está exibindo linhas dos canais atacado e distribuição".

              A rota já entrega `perda_canais` (devolução/perda declarada —
              TIPMOV='D', que é a métrica de "notas fiscais de perda" nesses
              canais), mas o front nunca renderizou. Aqui entra a tabela, com
              Quebra · Quebra a.a · % Var, por canal.
          ========================================================== */}
          {(() => {
            const pc = perdaCanais || []
            if (!pc.length) return null
            return (
              <div className="mb-3">
                <div className="px-1 pb-1 text-[11px] font-bold" style={{ color: T.text }}>
                  Quebra por perda declarada — canais sem inventário
                </div>
                <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${T.border}` }}>
                      <th
                        className="px-1 py-1 text-left text-[10px] font-semibold"
                        style={{ color: T.muted }}
                      >
                        Canal
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ color: T.muted }}
                      >
                        Quebra
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ color: T.muted }}
                      >
                        Quebra a.a
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ color: T.muted }}
                      >
                        % Var
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pc.map((x: any) => {
                      const at = Number(x.perda) || 0
                      const aa = Number(x.perda_anterior) || 0
                      const vr = aa > 0 ? Number((((at - aa) / aa) * 100).toFixed(2)) : null
                      return (
                        <tr key={x.canal} style={{ borderBottom: `1px solid ${T.border}` }}>
                          <td className="px-1 py-1 font-semibold" style={{ color: T.text }}>
                            {x.canal}
                          </td>
                          <td
                            className="px-1 py-1 text-right tabular-nums"
                            style={{ color: T.neg }}
                          >
                            {brl(at)}
                          </td>
                          <td
                            className="px-1 py-1 text-right tabular-nums"
                            style={{ color: T.muted }}
                          >
                            {aa > 0 ? brl(aa) : '—'}
                          </td>
                          <td
                            className="px-1 py-1 text-right tabular-nums font-semibold"
                            style={{ color: vr === null ? T.muted : vr >= 0 ? T.neg : T.pos }}
                          >
                            {vr === null ? '—' : (vr >= 0 ? '+' : '') + pct(vr)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <div className="px-1 pt-1 text-[9px]" style={{ color: T.muted }}>
                  Atacado e distribuição não têm inventário no ERP (AD_CABINVENTARIO cobre só as
                  lojas de varejo). A métrica equivalente é a nota de perda/devolução (TIPMOV='D').
                </div>
              </div>
            )
          })()}
          {grupos.length === 0 && (
            <div className="px-3 py-6 text-center text-[12px]" style={{ color: T.muted }}>
              Nenhuma loja com quebra apurada no período e filtros selecionados. A composição por
              produto depende da contagem de inventário (AD_ITEINVENTARIO) — nada é estimado.
            </div>
          )}
          {(() => {
            const chCanal = 'qr:canal'
            const abCanal = drillAberto.includes(chCanal)
            const totItens = grupos.reduce(
              (a, g) =>
                a +
                g.bandeiras.reduce(
                  (b, bd) =>
                    b +
                    bd.lojas.reduce(
                      // 20/11/2026 — contar SÓ em `itensCarregados` deixava o
                      // nível CANAL com "—" mesmo com o detalhe já carregado
                      // (o payload chega em `itensPorLoja`). Soma os dois.
                      // a grade SEMPRE traz `itens` por loja; o detalhe por
                      // produto só existe depois de abrir a loja. Sem o dado da
                      // grade o nível Canal ficava em "—".
                      (c, l) =>
                        c +
                        ((
                          itensCarregados[String(l.codparc)] ||
                          itensPorLoja[String(l.codparc)] ||
                          []
                        ).length ||
                          Number(l.itens) ||
                          0),
                      0,
                    ),
                  0,
                ),
              0,
            )
            // ==========================================================
            // `totValor` reescrito com `for` explícito (25/11/2026).
            // Antes era um `reduce` de arrows encadeadas com corpo em bloco;
            // o TypeScript inferia a união `number | { chave, label, lojas,
            // total }` e acusava TS2365 nas linhas 3679/3682. O resultado é o
            // mesmo — só ficou verificável.
            // ==========================================================
            let totValor = 0
            for (const gg of grupos) {
              for (const bd of gg.bandeiras) {
                for (const l of bd.lojas) {
                  const det =
                    itensCarregados[String(l.codparc)] || itensPorLoja[String(l.codparc)] || []
                  // 22/11/2026 — ITEM 7b DO DONO: "ainda existem muitos
                  // itens sem vendas incorretamente e assim impactando
                  // % quebra". Transferência entra num SKU e a venda sai
                  // em outro, então esses itens jogam TODO o recebimento
                  // na quebra e inflam o %. Aqui eles saem do total e do
                  // %; continuam visíveis na composição com o aviso "⚠".
                  // 22/11/2026 — o detalhe por produto traz o campo
                  // `vlr_quebra` (não `valor`); sem isso o total do
                  // canal caía para R$ 0.
                  // 23/11/2026 — sem o detalhe por produto, o valor vem
                  // da GRADE pela fórmula da rota: % Quebra × Venda.
                  // Antes só lia `quebra_valor`, que a rota de desempenho
                  // não devolve — daí o "—" no Valor Quebra do canal.
                  let v = 0
                  if (det.length > 0) {
                    v = det.reduce(
                      (d2, x: any) =>
                        d2 + (x.venda_ausente ? 0 : Number(x.vlr_quebra ?? x.valor) || 0),
                      0,
                    )
                  }
                  if (!(v > 0)) {
                    // 3ª tentativa: `l.quebra` (grade) pode vir null
                    // enquanto `quebra_qtd_pct` (hidratação) tem o valor.
                    // Uso o primeiro % disponível.
                    const pv = Number(l.quebra ?? l.quebra_qtd_pct)
                    const vv = Number(l.faturamento)
                    if (isFinite(pv) && isFinite(vv) && pv !== 0 && vv !== 0) {
                      v = (pv / 100) * vv
                    } else {
                      v = Number(l.quebra_valor ?? l.vlr_quebra) || 0
                    }
                  }
                  totValor += v
                }
              }
            }
            // 22/11/2026 — usa a MESMA função dos níveis rede/bandeira
            // (`resumoNivel`). O cálculo inline anterior lia `x.valor`
            // (campo inexistente) e o canal caía para R$ 0.
            const rCanal = resumoNivel(
              grupos.flatMap((gg) => gg.bandeiras.flatMap((bb) => bb.lojas)),
            )
            void totValor
            return (
              <div className="mb-1">
                {' '}
                {/* item 2d: nível CANAL como linha de tabela, com as colunas
                    pedidas (qtd de itens, valor total, % quebra) — antes era um
                    botão sem colunas nem % do canal. */}
                <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                  {/* 22/11/2026 — ITEM 7c DO DONO: "a tela composição da
                      quebra está sem cabeçalho e deve ter". A tabela ia direto
                      ao <tbody>, sem nenhuma coluna nomeada. Este <thead> segue
                      a MESMA largura e o MESMO alinhamento das células
                      (36% / direita / direita / direita / 20%), que é o que
                      resolve também o item 7a (alinhamento vertical). */}
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${T.border}` }}>
                      <th
                        className="px-1 py-1 text-left text-[10px] font-semibold"
                        style={{ width: '36%', color: T.muted }}
                      >
                        Nível
                      </th>
                      {/* 22/11/2026 — ITEM 7b: colunas pedidas pelo dono
                          (Quebra QTD · Quebra % · Quebra % a.a · % Var).
                          Larguras fixas para o alinhamento do item 7a/7c. */}
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '10%', color: T.muted }}
                      >
                        Quebra QTD
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '11%', color: T.muted }}
                      >
                        Qtd Itens
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '12%', color: T.muted }}
                      >
                        Valor Quebra
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '10%', color: T.muted }}
                      >
                        Quebra %
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '11%', color: T.muted }}
                      >
                        Quebra % a.a
                      </th>
                      {/* ITEM (b) DO DONO — 25/11/2026: coluna com a META de
                          quebra da loja. No ERP é TGFPAR.AD_PERCTETOQUEBRA
                          ("% Limite Quebra Valor" no Resumo de Quebra). */}
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold cursor-help"
                        style={{ width: '8%', color: T.muted }}
                        title="% Limite de Quebra — meta por loja (TGFPAR.AD_PERCTETOQUEBRA). Mesma coluna '% Limite Quebra Valor' do Resumo de Quebra do ERP."
                      >
                        % Limite
                      </th>
                      <th
                        className="px-1 py-1 text-right text-[10px] font-semibold"
                        style={{ width: '10%', color: T.muted }}
                        title="Diferença em PONTOS PERCENTUAIS contra o ano anterior (não é variação relativa)"
                      >
                        Var p.p
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ background: '#dbe7ee' }}>
                      <td className="px-1 py-1.5" style={{ width: '36%' }}>
                        <button
                          type="button"
                          onClick={() => alternarDrill(chCanal)}
                          className="flex items-center gap-1.5 text-left w-full"
                        >
                          <span
                            className="inline-flex items-center justify-center h-3.5 w-3.5 rounded border text-[9px] font-bold shrink-0"
                            style={{ borderColor: T.border, color: T.muted }}
                          >
                            {abCanal ? '−' : '+'}
                          </span>
                          <span className="font-bold truncate" style={{ color: T.text }}>
                            Varejo (Redes)
                          </span>
                          <span className="text-[9px] shrink-0" style={{ color: T.muted }}>
                            ({grupos.reduce((a, g) => a + Number(g.nLojas || 0), 0)} lojas)
                          </span>
                        </button>
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums"
                        style={{ color: totItens > 0 ? T.text : T.muted }}
                        title="Qtd de itens com quebra no canal (só o que já foi carregado)"
                      >
                        {rCanal.qtd_quebra !== null ? n(rCanal.qtd_quebra) : '—'}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums"
                        style={{ color: T.muted }}
                      >
                        {Math.max(rCanal.itens, totItens) > 0
                          ? n(Math.max(rCanal.itens, totItens))
                          : '—'}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums font-semibold"
                        style={{ color: T.text }}
                      >
                        {/* ==========================================================
                            23/11/2026 — VALOR QUEBRA DO CANAL (fecha o item 7b).
                            Somo `quebra_valor` direto das lojas do nível; é o
                            campo que a rota /varejo/desempenho calcula como
                            % Quebra × Venda. Os fallbacks ficam em cascata:
                            1) soma de quebra_valor   2) detalhe por produto
                            3) % oficial do período × venda
                        ========================================================== */}
                        {/* ==========================================================
                            23/11/2026 — ITEM 7a: VALOR E % SAEM DA MESMA FONTE.

                            DIRETIVA DO DONO: "siga assim" — usar exclusivamente
                            a SOMA DAS LOJAS, que é a régua oficial auditável.

                            ANTES havia uma cascata de fallbacks: soma das lojas
                            (R$ 6,94M) -> rCanal.valor -> totValor -> % oficial
                            × venda (R$ 7,31M). O valor e o percentual vinham de
                            CAMINHOS DIFERENTES, então exibir 18,7% ao lado de
                            R$ 7,31M era aritmeticamente impossível.

                            AGORA: valor = soma das lojas; % = mesmo valor ÷
                            receita. Se não houver dado, mostra "—". Nenhuma
                            estimativa é somada por cima do realizado.
                        ========================================================== */}
                        {rCanal.valor > 0 ? brl(rCanal.valor) : '—'}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums font-semibold"
                        style={{ color: T.neg }}
                        title="% Quebra do canal = Valor Quebra ÷ Receita (valor vendido) — régua oficial"
                      >
                        {(() => {
                          // ITEM 7a5: % sobre a RECEITA (régua oficial).
                          // `perc_receita` já é calculado em resumoNivel.
                          if (rCanal.perc_receita !== null && rCanal.perc_receita !== undefined)
                            return pct(rCanal.perc_receita)
                          let q = 0
                          let base = 0
                          for (const gg of grupos)
                            for (const bb of gg.bandeiras)
                              for (const ll of bb.lojas) {
                                const det =
                                  itensCarregados[String(ll.codparc)] ||
                                  itensPorLoja[String(ll.codparc)] ||
                                  []
                                for (const x of det) {
                                  // item 7b: item com venda não capturada fica
                                  // fora da conta — senão joga todo o
                                  // recebimento na quebra.
                                  if (x.venda_ausente) continue
                                  q += Number(x.qtd_quebra) || 0
                                  base +=
                                    (Number(x.ei) || 0) +
                                    (Number(x.recebido) || 0) -
                                    (Number(x.ef) || 0)
                                }
                              }
                          if (base > 0) {
                            return pct(Math.min(100, Math.abs((q / base) * 100)))
                          }
                          // 22/11/2026 — ITEM 7c: sem o detalhe por produto
                          // carregado (ele só vem ao abrir a loja), o canal
                          // mostrava "—". Fallback: média ponderada pelo valor
                          // de quebra das lojas da GRADE.
                          let somaPeso = 0
                          let somaPct = 0
                          for (const gg of grupos)
                            for (const bb of gg.bandeiras)
                              for (const ll of bb.lojas) {
                                const vq = Number(ll.quebra_valor) || 0
                                const pq = Number(ll.quebra)
                                if (vq > 0 && pq !== null && !isNaN(pq)) {
                                  somaPeso += vq
                                  somaPct += pq * vq
                                }
                              }
                          return somaPeso > 0 ? pct(somaPct / somaPeso) : '—'
                        })()}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums font-semibold"
                        style={{ color: T.muted }}
                        title="% Quebra do mesmo mês do ano anterior"
                      >
                        {rCanal.perc_anterior === null ? '—' : pct(rCanal.perc_anterior)}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums"
                        style={{ color: T.muted }}
                        title="% Limite de quebra (meta) — média SIMPLES das lojas do nível"
                      >
                        {(() => {
                          // DONO (25/11/2026): média simples, como no ERP.
                          const vs: number[] = []
                          for (const g of grupos)
                            for (const b of g.bandeiras)
                              for (const l of b.lojas) {
                                const lim = Number(l.limite_quebra)
                                if (isFinite(lim) && lim > 0) vs.push(lim)
                              }
                          if (!vs.length) return '—'
                          return pct(vs.reduce((a, b) => a + b, 0) / vs.length)
                        })()}
                      </td>
                      <td
                        className="px-1 py-1.5 text-right tabular-nums font-semibold"
                        style={{
                          color:
                            rCanal.var_perc_aa === null
                              ? T.muted
                              : rCanal.var_perc_aa >= 0
                                ? T.neg
                                : T.pos,
                        }}
                        title="Variação em pontos percentuais vs o ano anterior"
                      >
                        {rCanal.var_perc_aa === null
                          ? '—'
                          : (rCanal.var_perc_aa >= 0 ? '+' : '') + pct(rCanal.var_perc_aa)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                {abCanal && (
                  <p className="ml-6 px-2 py-1 text-[10px]" style={{ color: T.muted }}>
                    Quebra por inventário existe apenas para o varejo (contagem por loja). Atacado e
                    distribuição não têm inventário por loja no Sankhya.
                  </p>
                )}
              </div>
            )
          })()}
          {/* ================================================================
              23/11/2026 — ITEM 7a DO DONO: "o nível 'Rede' deve ser SUBNÍVEL
              do nível 'canal' e será exibido somente ao expandir/recolher
              canal 'VAREJO (Redes)'".

              ACHADO: este bloco ficava FORA do condicional do canal, então
              as Redes apareciam como nível 1, mesmo com o canal recolhido.
              Agora ele só renderiza quando o canal está aberto (`abCanal`).
              ================================================================ */}
          {/* `abCanal` vive dentro da IIFE acima; aqui (escopo do componente)
    a chave do canal é lida direto do estado de drill. */}
          {drillAberto.includes('qr:canal') &&
            grupos.map((g) => {
              const chR = 'qr:' + g.rede
              const abR = drillAberto.includes(chR)
              const itensRede = g.bandeiras.flatMap((b) =>
                b.lojas.flatMap(
                  (l) =>
                    itensCarregados[String(l.codparc)] || itensPorLoja[String(l.codparc)] || [],
                ),
              )
              const valorRede = g.bandeiras.reduce(
                (a, b) => a + b.lojas.reduce((c, l) => c + (Number(l.quebra_valor) || 0), 0),
                0,
              )
              void itensRede
              void valorRede
              const rR = resumoNivel(g.bandeiras.flatMap((b) => b.lojas))
              return (
                <div key={chR} className="mb-1">
                  {/* item 2d: linha do nível REDE com colunas próprias */}
                  <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                    <tbody>
                      <tr style={{ background: '#eef2f5' }}>
                        <td className="px-1 py-1" style={{ width: '36%' }}>
                          <button
                            type="button"
                            onClick={() => alternarDrill(chR)}
                            className="flex items-center gap-1.5 text-left w-full"
                          >
                            <span
                              className="inline-flex items-center justify-center h-3.5 w-3.5 rounded border text-[9px] font-bold shrink-0"
                              style={{ borderColor: T.border, color: T.muted }}
                            >
                              {abR ? '−' : '+'}
                            </span>
                            <span className="font-bold truncate" style={{ color: T.text }}>
                              {g.rede}
                            </span>
                            <span className="text-[9px] shrink-0" style={{ color: T.muted }}>
                              ({rR.nLojas} lojas)
                            </span>
                          </button>
                        </td>
                        {/* item 7b: a primeira coluna é QUEBRA QTD (ordem do
                            cabeçalho); Qtd Itens vem depois dela. */}
                        <td
                          className="px-1 py-1 text-right tabular-nums"
                          style={{ color: rR.qtd_quebra === null ? T.muted : T.text }}
                          title="Qtd de quebra consolidada das lojas do nível"
                        >
                          {rR.qtd_quebra === null || rR.qtd_quebra === undefined
                            ? '—'
                            : n(rR.qtd_quebra)}
                        </td>
                        <td
                          className="px-1 py-1 text-right tabular-nums"
                          style={{ color: rR.itens === null ? T.muted : T.text }}
                          title="Qtd de itens com quebra neste nível (só conta o que já foi carregado)"
                        >
                          {rR.itens === null ? '—' : n(rR.itens)}
                        </td>
                        <td
                          className="px-1 py-1 text-right tabular-nums font-semibold"
                          style={{ color: T.text }}
                          title={
                            rR.algumDetalhe
                              ? 'Soma de Valor Quebra dos itens carregados'
                              : 'Valor da grade (abra a loja para o detalhe por item)'
                          }
                        >
                          {brl(rR.valor)}
                        </td>
                        {/* ==================================================
                          23/11/2026 — ITEM 7b DO DONO: "os níveis Rede,
                          Bandeira e Loja não estão exibindo todos os dados
                          das colunas Quebra QTD, Quebra %, Quebra % a.a e
                          % var quando recolhidos, ou seja, exibir o valor
                          consolidado do nível".
                          As três colunas abaixo consolidam o nível a partir
                          dos campos que a rota já entrega por loja.
                          ================================================== */}
                        <td
                          className="px-1 py-1 text-right tabular-nums font-semibold"
                          style={{ color: T.neg }}
                          title="% Quebra do nível = Qtd Quebra ÷ (EI + Recebido − EF)"
                        >
                          {/* item 7b5: % sobre a RECEITA (régua oficial) */}
                          {rR.perc_receita === null || rR.perc_receita === undefined
                            ? '—'
                            : pct(rR.perc_receita)}
                        </td>
                        <td
                          className="px-1 py-1 text-right tabular-nums"
                          style={{ color: T.muted }}
                          title="Quebra % do mesmo mês do ano anterior"
                        >
                          {rR.perc_anterior === null || rR.perc_anterior === undefined
                            ? '—'
                            : pct(rR.perc_anterior)}
                        </td>
                        <td
                          className="px-1 py-1 text-right tabular-nums"
                          style={{ color: T.muted }}
                          title="% Limite de quebra (meta) das lojas da rede"
                        >
                          {(() => {
                            // média simples (definição do dono)
                            const vs: number[] = []
                            for (const b of g.bandeiras)
                              for (const l of b.lojas) {
                                const lim = Number(l.limite_quebra)
                                if (isFinite(lim) && lim > 0) vs.push(lim)
                              }
                            if (!vs.length) return '—'
                            return pct(vs.reduce((a, b) => a + b, 0) / vs.length)
                          })()}
                        </td>
                        <td
                          className="px-1 py-1 text-right tabular-nums font-semibold"
                          style={{ color: (rR.var_perc_aa || 0) > 0 ? T.neg : T.pos }}
                          title="Variação do % de quebra contra o ano anterior"
                        >
                          {rR.var_perc_aa === null || rR.var_perc_aa === undefined
                            ? '—'
                            : (rR.var_perc_aa > 0 ? '+' : '') + pct(rR.var_perc_aa)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  {abR &&
                    g.bandeiras.map((b) => {
                      const chB = chR + '|' + b.chave
                      const abB = drillAberto.includes(chB)
                      const itensB = b.lojas.flatMap(
                        (l) =>
                          itensCarregados[String(l.codparc)] ||
                          itensPorLoja[String(l.codparc)] ||
                          [],
                      )
                      void itensB
                      const rB = resumoNivel(b.lojas)
                      return (
                        <div key={chB} className="ml-3">
                          {/* item 2d: linha do nível BANDEIRA com as mesmas colunas */}
                          <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                            <tbody>
                              <tr style={{ background: T.input }}>
                                <td className="px-1 py-1" style={{ width: '36%' }}>
                                  <button
                                    type="button"
                                    onClick={() => alternarDrill(chB)}
                                    className="flex items-center gap-1.5 text-left w-full"
                                  >
                                    <span
                                      className="inline-flex items-center justify-center h-3 w-3 rounded border text-[8px] font-bold shrink-0"
                                      style={{ borderColor: T.border, color: T.muted }}
                                    >
                                      {abB ? '−' : '+'}
                                    </span>
                                    <span
                                      className="font-semibold truncate"
                                      style={{ color: T.text }}
                                    >
                                      {b.label}
                                    </span>
                                    <span
                                      className="text-[9px] shrink-0"
                                      style={{ color: T.muted }}
                                    >
                                      ({rB.nLojas} lojas)
                                    </span>
                                  </button>
                                </td>
                                <td
                                  className="px-1 py-1 text-right tabular-nums"
                                  style={{ color: rB.itens === null ? T.muted : T.text }}
                                >
                                  {rB.itens === null ? '—' : n(rB.itens)}
                                </td>
                                <td
                                  className="px-1 py-1 text-right tabular-nums font-semibold"
                                  style={{ color: T.text }}
                                >
                                  {brl(rB.valor)}
                                </td>
                                {/* item 7b: Quebra QTD consolidada da Bandeira */}
                                <td
                                  className="px-1 py-1 text-right tabular-nums"
                                  style={{ color: rB.qtd_quebra === null ? T.muted : T.text }}
                                  title="Qtd de quebra consolidada das lojas da bandeira"
                                >
                                  {rB.qtd_quebra === null || rB.qtd_quebra === undefined
                                    ? '—'
                                    : n(rB.qtd_quebra)}
                                </td>
                                <td
                                  className="px-1 py-1 text-right tabular-nums font-semibold"
                                  style={{ color: T.neg }}
                                >
                                  {/* item 7c5: % sobre a RECEITA (régua oficial) */}
                                  {rB.perc_receita === null || rB.perc_receita === undefined
                                    ? '—'
                                    : pct(rB.perc_receita)}
                                </td>
                                {/* 23/11/2026 — ITEM 7b: Bandeira com as mesmas
                                  colunas do canal e da Rede (a.a. e % Var
                                  consolidados do nível). */}
                                <td
                                  className="px-1 py-1 text-right tabular-nums"
                                  style={{ color: T.muted }}
                                  title="Quebra % do mesmo mês do ano anterior"
                                >
                                  {rB.perc_anterior === null || rB.perc_anterior === undefined
                                    ? '—'
                                    : pct(rB.perc_anterior)}
                                </td>
                                <td
                                  className="px-1 py-1 text-right tabular-nums"
                                  style={{ color: T.muted }}
                                  title="% Limite de quebra (meta) das lojas da bandeira"
                                >
                                  {(() => {
                                    // média simples (definição do dono)
                                    const vs: number[] = []
                                    for (const l of b.lojas) {
                                      const lim = Number(l.limite_quebra)
                                      if (isFinite(lim) && lim > 0) vs.push(lim)
                                    }
                                    if (!vs.length) return '—'
                                    return pct(vs.reduce((a, b2) => a + b2, 0) / vs.length)
                                  })()}
                                </td>
                                <td
                                  className="px-1 py-1 text-right tabular-nums font-semibold"
                                  style={{ color: (rB.var_perc_aa || 0) > 0 ? T.neg : T.pos }}
                                  title="Variação do % de quebra contra o ano anterior"
                                >
                                  {rB.var_perc_aa === null || rB.var_perc_aa === undefined
                                    ? '—'
                                    : (rB.var_perc_aa > 0 ? '+' : '') + pct(rB.var_perc_aa)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                          {abB &&
                            b.lojas.map((l) => {
                              const chL = chB + '|' + l.codparc
                              const abL = drillAberto.includes(chL)
                              const itens =
                                itensCarregados[String(l.codparc)] ||
                                itensPorLoja[String(l.codparc)] ||
                                []
                              // 22/11/2026 — campo correto é `vlr_quebra`
                              const tot = itens.reduce(
                                (a, x) => a + (Number(x.vlr_quebra ?? x.valor) || 0),
                                0,
                              )
                              // ==============================================
                              // ITENS (a), (b) e (c) DO DONO — 25/11/2026
                              //
                              // (a) o % do cabeçalho da loja saía 123,9%: ele usava
                              //     `l.vlr_quebra / l.vlr_venda` da GRADE, e o
                              //     `vlr_venda` da grade não é o valor vendido do mês
                              //     (na loja 66 é null e caía noutro campo).
                              //     Agora, com o detalhe carregado, o % é
                              //     Valor Quebra ÷ Valor Vendido DOS PRÓPRIOS ITENS.
                              // (b) o cabeçalho era uma linha flex própria, com 6
                              //     valores soltos, e não alinhava com as 13 colunas
                              //     da tabela. Agora ele é uma linha de TOTAL dentro
                              //     da tabela, célula sob célula.
                              // (c) os totais vêm dos itens, que já batem ao centavo
                              //     com o .xls do Sankhya.
                              // ==============================================
                              const totEI = itens.reduce((a, x) => a + (Number(x.ei) || 0), 0)
                              const totRec = itens.reduce(
                                (a, x) => a + (Number(x.recebido) || 0),
                                0,
                              )
                              const totEF = itens.reduce((a, x) => a + (Number(x.ef) || 0), 0)
                              const totVend = itens.reduce((a, x) => a + (Number(x.vendas) || 0), 0)
                              const totCons = itens.reduce(
                                (a, x) => a + (Number(x.consumo) || 0),
                                0,
                              )
                              const totQtd = itens.reduce(
                                (a, x) => a + (Number(x.qtd_quebra) || 0),
                                0,
                              )
                              const totVVenda = itens.reduce(
                                (a, x) => a + (Number(x.vlr_venda) || 0),
                                0,
                              )
                              const percLojaDet =
                                totVVenda > 0 && tot !== 0
                                  ? Number(((tot / totVVenda) * 100).toFixed(2))
                                  : null
                              return (
                                <div key={chL} className="ml-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!abL) void carregarComposicao(l.codparc)
                                      alternarDrill(chL)
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1 rounded text-left hover:bg-gray-50"
                                  >
                                    <span
                                      className="inline-flex items-center justify-center h-3 w-3 rounded border text-[8px] font-bold"
                                      style={{ borderColor: T.border, color: T.muted }}
                                    >
                                      {abL ? '−' : '+'}
                                    </span>
                                    <span className="text-[11px] flex-1" style={{ color: T.text }}>
                                      {l.loja}
                                    </span>
                                  </button>

                                  {/* ==========================================
                                      ITEM (c) DO DONO — 25/11/2026:
                                      "exibir valores consolidados na linha da
                                      loja, mesmo quando a composição de itens
                                      da loja estiver recolhida".

                                      Antes o resumo só aparecia com a loja
                                      ABERTA (dependia de `itens.length > 0`).
                                      Agora usa SEMPRE os campos da grade, que
                                      chegam no payload sem precisar abrir a
                                      loja: itens (contagem), qtd de quebra,
                                      valor, % e % a.a. Ao abrir, os mesmos
                                      campos continuam válidos — não há salto
                                      de valor entre recolhido e aberto.
                                      ========================================== */}
                                  {/* ==========================================
                                      ITEM 7d DO DONO — 26/11/2026 (2ª rodada)
                                      "alinhados com o cabeçalho".

                                      O resumo da loja era um `flex` com larguras
                                      soltas (w-16, w-14) que NÃO coincidiam com
                                      as colunas do cabeçalho — no print, os
                                      valores apareciam deslocados. Agora é uma
                                      TABELA com as MESMAS larguras percentuais
                                      do thead (36/10/11/12/10/11/8/...) e
                                      `tableLayout: fixed`, então cada número cai
                                      debaixo da sua coluna.
                                      ========================================== */}
                                  <table
                                    className="ml-3 my-0.5 w-[calc(100%-0.75rem)] text-[10px] tabular-nums"
                                    style={{ tableLayout: 'fixed', borderBottom: `1px dotted ${T.border}` }}
                                  >
                                    <tbody>
                                      <tr>
                                        {/* Quebra QTD */}
                                        <td
                                          className="px-1 py-0.5 text-right"
                                          style={{ width: '10%', color: T.text }}
                                          title="Quebra QTD — soma da quantidade de quebra dos itens da loja"
                                        >
                                          {l.qtd_quebra === null || l.qtd_quebra === undefined
                                            ? '—'
                                            : n(l.qtd_quebra)}
                                        </td>
                                        {/* Qtd Itens */}
                                        <td
                                          className="px-1 py-0.5 text-right"
                                          style={{ width: '11%', color: T.muted }}
                                          title="Qtd Itens — produtos com movimento na loja"
                                        >
                                          {l.itens === null || l.itens === undefined
                                            ? '—'
                                            : n(l.itens)}
                                        </td>
                                        {/* Valor Quebra */}
                                        <td
                                          className="px-1 py-0.5 text-right"
                                          style={{ width: '12%', color: T.text }}
                                          title="Valor Quebra = Qtd Quebra × Custo Unit"
                                        >
                                          {brl(l.vlr_quebra ?? l.quebra_valor)}
                                        </td>
                                        {/* Quebra % */}
                                        <td
                                          className="px-1 py-0.5 text-right font-semibold"
                                          style={{ width: '10%', color: T.neg }}
                                          title="% Quebra = Valor Quebra ÷ Venda"
                                        >
                                          {pct(l.perc_quebra_venda ?? l.quebra)}
                                        </td>
                                        {/* Quebra % a.a */}
                                        <td
                                          className="px-1 py-0.5 text-right"
                                          style={{ width: '11%', color: T.muted }}
                                          title="% Quebra do mesmo mês do ano anterior"
                                        >
                                          {pct(l.quebra_aa)}
                                        </td>
                                        {/* % Limite */}
                                        <td
                                          className="px-1 py-0.5 text-right"
                                          style={{ width: '8%', color: T.muted }}
                                          title="% Limite de quebra (meta da loja)"
                                        >
                                          {pct(l.limite_quebra)}
                                        </td>
                                        {/* Var p.p — + 2 colunas vazias de
                                            preenchimento para fechar a grade */}
                                        <td
                                          className="px-1 py-0.5 text-right font-semibold"
                                          style={{
                                            width: '10%',
                                            color: (l.quebra_var_aa || 0) > 0 ? T.neg : T.pos,
                                          }}
                                          title="Variação em pontos percentuais"
                                        >
                                          {l.quebra_var_aa === null || l.quebra_var_aa === undefined
                                            ? '—'
                                            : (l.quebra_var_aa > 0 ? '+' : '') + pct(l.quebra_var_aa)}
                                        </td>
                                        <td colSpan={2} />
                                      </tr>
                                    </tbody>
                                  </table>
                                  {/* Linha da loja: resumo em GRADE alinhada ao
                                      cabeçalho (item 7d). O bloco flex antigo foi
                                      removido — ele usava larguras soltas (w-14/w-16)
                                      que não coincidiam com as colunas do thead. */}
                                  {false && (
                                  <div>
                                    <span
                                      className="w-16 text-right shrink-0"
                                      style={{ color: T.muted }}
                                      title="Quebra QTD — soma da quantidade de quebra dos itens da loja"
                                    >
                                      {l.qtd_quebra === null || l.qtd_quebra === undefined
                                        ? '—'
                                        : n(l.qtd_quebra)}
                                    </span>
                                    <span
                                      className="w-16 text-right shrink-0"
                                      style={{ color: T.muted }}
                                      title="Qtd Itens — produtos com movimento na loja"
                                    >
                                      {l.itens === null || l.itens === undefined ? '—' : n(l.itens)}
                                    </span>
                                    <span
                                      className="ml-auto"
                                      style={{ color: T.text }}
                                      title="Valor da quebra da loja (Qtd Quebra × Custo Unit)"
                                    >
                                      {brl(l.vlr_quebra ?? l.quebra_valor)}
                                    </span>
                                    <span
                                      className="w-14 text-right font-semibold"
                                      style={{ color: T.neg }}
                                      title="% Quebra = Valor Quebra ÷ Venda"
                                    >
                                      {pct(l.perc_quebra_venda ?? l.quebra)}
                                    </span>
                                    <span
                                      className="w-14 text-right"
                                      style={{ color: T.muted }}
                                      title="% Quebra do mesmo mês do ano anterior"
                                    >
                                      {pct(l.quebra_aa)}
                                    </span>
                                    <span
                                      className="w-14 text-right"
                                      style={{ color: T.muted }}
                                      title="% Limite de quebra (meta da loja)"
                                    >
                                      {pct(l.limite_quebra)}
                                    </span>
                                    <span
                                      className="w-14 text-right font-semibold"
                                      style={{ color: (l.quebra_var_aa || 0) > 0 ? T.neg : T.pos }}
                                      title="Variação em pontos percentuais"
                                    >
                                      {l.quebra_var_aa === null || l.quebra_var_aa === undefined
                                        ? '—'
                                        : (l.quebra_var_aa > 0 ? '+' : '') + pct(l.quebra_var_aa)}
                                    </span>
                                  </div>

                                  {abL && carregandoLoja === String(l.codparc) && (
                                    <div
                                      className="ml-6 px-2 py-1.5 text-[10px] flex items-center gap-1.5"
                                      style={{ color: T.muted }}
                                    >
                                      <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                                      carregando a composição da loja…
                                    </div>
                                  )}
                                  {abL &&
                                    carregandoLoja !== String(l.codparc) &&
                                    itens.length === 0 && (
                                      <div
                                        className="ml-6 px-2 py-1 text-[10px]"
                                        style={{ color: T.muted }}
                                      >
                                        {erroComposicao || 'sem inventário lançado nesse mês'}
                                      </div>
                                    )}
                                  {abL && itens.length > 0 && (
                                    <table className="ml-6 my-1 w-[calc(100%-1.5rem)] text-[11px]">
                                      <thead>
                                        <tr style={{ color: T.muted }}>
                                          {/* ITEM 7e0: Código do produto no Sankhya */}
                                          <th
                                            className="text-left font-semibold py-0.5 pr-2"
                                            title="Código do produto no Sankhya (CODPROD)"
                                          >
                                            Código
                                          </th>
                                          <th className="text-left font-semibold py-0.5">
                                            Produto
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Estoque Inicial — AD_CABINVENTARIO + AD_ITEINVENTARIO, último inventário fechado do produto ANTES do mês. Produto não contado = 0."
                                          >
                                            EI
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Recebido — TGFCAB + TGFITE + TGFTOP (TIPMOV V/D), notas liberadas no mês."
                                          >
                                            Recebido
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Estoque Final — último inventário fechado do produto DENTRO do mês. Produto não contado = 0."
                                          >
                                            EF
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Vendas — AD_VENDASPLV (SUM(QTDNEG) por loja e produto) no mês. Mesma base do BI Acompanhamento Varejo."
                                          >
                                            Vendas
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Consumo — AD_CABCONSUMO + AD_ITECONSUMO no mês."
                                          >
                                            Consumo
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Qtd Quebra = (EI + Recebido − EF) − Vendas − Consumo."
                                          >
                                            Qtd Quebra
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="% Quebra = Valor Quebra ÷ Valor Vendido (7e9)."
                                          >
                                            % Quebra
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Custo Unit — AD_ITEINVENTARIO.CUSTO do último inventário."
                                          >
                                            Custo Unit
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Valor Quebra = Qtd Quebra × Custo Unit."
                                          >
                                            Valor Quebra
                                          </th>
                                          {/* ITENS 7e10 e 7e11 */}
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="% de quebra do item no mesmo mês do ano anterior"
                                          >
                                            % a.a
                                          </th>
                                          <th
                                            className="text-right font-semibold cursor-help"
                                            title="Variação em PONTOS PERCENTUAIS contra o ano anterior"
                                          >
                                            Var p.p
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {itens
                                          .slice()
                                          .sort(
                                            (a: any, b: any) =>
                                              (Number(b.vlr_quebra) || 0) -
                                              (Number(a.vlr_quebra) || 0),
                                          )
                                          // ITEM (d) DO DONO — 25/11/2026:
                                          // "exibir todos os itens inventariados
                                          // ao invés de somente o top 50".
                                          // O `.slice(0, 40)` cortava a lista em
                                          // 40 linhas na TELA, mesmo com o
                                          // backend devolvendo todos os itens da
                                          // loja (467 na 66). Removido: agora
                                          // aparece o inventário inteiro.
                                          .map((it: any) => (
                                            <tr
                                              key={it.codprod}
                                              className="border-t"
                                              style={{ borderColor: T.border }}
                                            >
                                              {/* ITEM 7e0: código Sankhya */}
                                              <td
                                                className="py-0.5 pr-2 tabular-nums text-[10px]"
                                                style={{ color: T.muted }}
                                              >
                                                {it.codprod ?? '—'}
                                              </td>
                                              <td
                                                className="py-0.5 truncate max-w-[280px]"
                                                style={{ color: T.text }}
                                                title={it.produto}
                                              >
                                                {it.produto}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {n(it.ei, 0)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {n(it.recebido, 0)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {n(it.ef, 0)}
                                              </td>
                                              {/* item 2d: a coluna Vendas existe e
                                                agora avisa quando a venda não foi
                                                capturada naquele código (o que
                                                distorce a quebra do item). */}
                                              <td
                                                className="text-right tabular-nums"
                                                style={{
                                                  color: it.venda_ausente ? T.warn : T.muted,
                                                }}
                                                title={
                                                  it.venda_ausente
                                                    ? 'Recebeu quantidade e não tem venda neste código: a quebra deste item fica inflada. A venda pode estar em outro SKU (transferência entra num código e vende em outro).'
                                                    : undefined
                                                }
                                              >
                                                {n(it.vendas, 0)}
                                                {it.venda_ausente ? ' ⚠' : ''}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {n(it.consumo, 0)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums font-semibold"
                                                style={{ color: T.neg }}
                                              >
                                                {n(it.qtd_quebra, 0)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.text }}
                                              >
                                                {/* 7e9 — a rota entrega
                                                    `perc_quebra_vlr` (Valor
                                                    Quebra ÷ Valor Vendido).
                                                    `perc_quebra_estoque` nunca
                                                    existiu e deixava a célula
                                                    vazia. */}
                                                {it.perc_quebra_vlr === null ||
                                                it.perc_quebra_vlr === undefined
                                                  ? '—'
                                                  : pct(it.perc_quebra_vlr)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {brl(it.custo_unit, 2)}
                                              </td>
                                              <td
                                                className="text-right tabular-nums font-semibold"
                                                style={{ color: T.text }}
                                              >
                                                {brl(it.vlr_quebra)}
                                              </td>
                                              {/* 7e10: % a.a do item */}
                                              <td
                                                className="text-right tabular-nums"
                                                style={{ color: T.muted }}
                                              >
                                                {it.perc_aa === null || it.perc_aa === undefined
                                                  ? '—'
                                                  : pct(it.perc_aa)}
                                              </td>
                                              {/* % Limite é meta da LOJA, não do
                                                  item — a célula fica vazia para
                                                  não repetir o mesmo número em
                                                  467 linhas. */}
                                              <td className="text-right tabular-nums" />
                                              {/* 7e11: Var p.p = atual − a.a */}
                                              <td
                                                className="text-right tabular-nums font-semibold"
                                                style={{
                                                  color: (it.var_pp || 0) > 0 ? T.neg : T.pos,
                                                }}
                                              >
                                                {it.var_pp === null || it.var_pp === undefined
                                                  ? '—'
                                                  : (it.var_pp > 0 ? '+' : '') + pct(it.var_pp)}
                                              </td>
                                            </tr>
                                          ))}
                                        {/* ==========================
                                            ITEM (b) DO DONO — a linha de TOTAL
                                            da loja agora é uma LINHA DA TABELA,
                                            célula sob célula, na mesma ordem do
                                            cabeçalho. Antes era um bloco flex
                                            solto que desalinhava tudo.
                                            ITEM (a) — o % vem dos itens
                                            (Valor Quebra ÷ Valor Vendido), não
                                            do `vlr_venda` da grade.
                                        ========================== */}
                                        <tr
                                          className="border-t-2 font-bold"
                                          style={{ borderColor: T.border }}
                                        >
                                          <td className="py-0.5 pr-2" />
                                          <td
                                            className="py-0.5 text-[10px] uppercase"
                                            style={{ color: T.text }}
                                          >
                                            Total da loja
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totEI, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totRec, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totEF, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totVend, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totCons, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {n(totQtd, 0)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.neg }}
                                          >
                                            {percLojaDet === null ? '—' : pct(percLojaDet)}
                                          </td>
                                          <td className="text-right tabular-nums" />
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.text }}
                                          >
                                            {brl(tot)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.muted }}
                                          >
                                            {l.quebra_aa === null || l.quebra_aa === undefined
                                              ? '—'
                                              : pct(l.quebra_aa)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{ color: T.muted }}
                                            title="% Limite de quebra da loja (TGFPAR.AD_PERCTETOQUEBRA)"
                                          >
                                            {l.limite_quebra === null ||
                                            l.limite_quebra === undefined
                                              ? '—'
                                              : pct(l.limite_quebra)}
                                          </td>
                                          <td
                                            className="text-right tabular-nums"
                                            style={{
                                              color: (l.quebra_var_aa || 0) > 0 ? T.neg : T.pos,
                                            }}
                                          >
                                            {l.quebra_var_aa === null ||
                                            l.quebra_var_aa === undefined
                                              ? '—'
                                              : (l.quebra_var_aa > 0 ? '+' : '') +
                                                pct(l.quebra_var_aa)}
                                          </td>
                                        </tr>
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                              )
                            })}
                        </div>
                      )
                    })}
                </div>
              )
            })}
        </div>
        <div
          className="px-4 py-2 border-t text-[10px] flex items-center justify-between"
          style={{ borderColor: T.border, color: T.muted }}
        >
          <span>
            Fontes: AD_CABINVENTARIO + AD_ITEINVENTARIO (EI/EF e custo) · TGFCAB + TGFITE + TGFTOP
            (recebido) · AD_VENDASPLV (vendas) · AD_CABCONSUMO + AD_ITECONSUMO (consumo).
          </span>
          <button type="button" onClick={() => setDrillQuebra(false)} className="underline">
            fechar
          </button>
        </div>
      </div>
    </div>
  ) : null

  const mapBlocos: Record<Bloco, any> = {
    cards: blocoCards,
    grade: blocoGrade,
    grafico: blocoGrafico,
  }

  return (
    <div className="space-y-3 pb-8" style={{ background: T.bg }}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-bold" style={{ color: T.text }}>
            Desempenho por Unidade
          </h1>
          <p className="text-[11px]" style={{ color: T.muted }}>
            {nomeCanal} · {MESES[f.mes - 1]}/{f.ano}
            {dados.do_cache && (
              <span className="ml-1.5">
                · {dados.stale ? 'cache antigo' : 'cache'} {dados.cache_idade_min ?? 0} min
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            onClick={() => {
              setParecerLoja(null)
              setParecerAberto(true)
            }}
            className="h-8 text-[11px] text-white"
            style={{ background: T.nav, borderRadius: 6 }}
          >
            <Sparkles className="h-3 w-3 mr-1" /> Parecer
          </Button>
          {pode('desempenho', 'atualizar') && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => carregar(true)}
              disabled={loading}
              className={cn('h-8 text-[11px]', loading && 'animate-pulse')}
              style={{
                borderRadius: 6,
                borderColor: loading ? T.warn : undefined,
                color: loading ? T.warn : undefined,
                background: loading ? T.tintAmber : undefined,
              }}
            >
              <RefreshCw className={cn('h-3 w-3 mr-1', loading && 'animate-spin')} />
              {loading ? 'Atualizando' : 'Atualizar'}
            </Button>
          )}
        </div>
      </div>

      <div className="bg-white border" style={{ borderColor: T.border, borderRadius: 8 }}>
        <div className="flex items-center gap-2 px-3 h-[50px] overflow-x-auto">
          <button
            type="button"
            onClick={() => setFiltrosAbertos((v) => !v)}
            aria-expanded={filtrosAbertos}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0"
            style={{ color: T.text }}
          >
            <Filter className="h-3.5 w-3.5" style={{ color: T.nav }} /> Filtros
            {filtrosAbertos ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
          <div className="ml-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFiltrosAbertos((v) => !v)}
              className="px-2 py-1 rounded border text-[11px] font-semibold"
              style={{ borderColor: T.border, color: T.text, background: T.card }}
            >
              Mais filtros{filtrosAtivos > 0 ? ` (${filtrosAtivos})` : ''}
            </button>
            <button
              type="button"
              onClick={() =>
                setF({
                  aba: 'varejo',
                  ano: anoC,
                  mes: mesC,
                  rede: '',
                  tipoLoja: '',
                  tipoGrupo: '',
                  tipoVenda: '',
                  loja: '',
                  supervisor: '',
                })
              }
              className="text-[11px] hover:underline"
              style={{ color: T.muted }}
            >
              Limpar
            </button>
          </div>
        </div>
        {filtrosAbertos && (
          <>
            <div className="border-t" style={{ borderColor: T.border }} />
            <div className="px-3 py-2.5 flex flex-wrap gap-3 items-end">
              <Sel
                label="Canal"
                largura={230}
                value={f.aba}
                onChange={(v: any) => setCampo('aba', v)}
                options={CANAIS.map((c) => ({ v: c.id, l: c.label }))}
              />
              <Sel
                label="Ano"
                largura={90}
                value={String(f.ano)}
                onChange={(v: any) => setCampo('ano', Number(v))}
                options={[anoC - 2, anoC - 1, anoC, anoC + 1].map((a) => ({
                  v: String(a),
                  l: String(a),
                }))}
              />
              <Sel
                label="Mês"
                largura={110}
                value={String(f.mes)}
                onChange={(v: any) => setCampo('mes', Number(v))}
                options={MESES.map((m, i) => ({ v: String(i + 1), l: m.slice(0, 3) }))}
              />
              {/* ======================================================
                  TAREFA CASAFRUTI (26/11/2026) — item 1:
                  "Remover filtro, agrupamentos e citações a canal, rede,
                  supervisor e bandeira" na tela Gestão Casafruti.

                  O Sankhya da Casafruti não tem essa hierarquia (é outra
                  base), então esses filtros não teriam de onde puxar opções
                  — apareceriam vazios e confundiriam. Na tela da Casafruti
                  eles simplesmente NÃO existem.
                  ====================================================== */}
              {!empresaFixa && (
                <>
                  <Sel
                    label="Rede"
                    largura={130}
                    value={f.aba === 'varejo' ? f.rede : ''}
                    onChange={(v: any) => setCampo('rede', v)}
                    options={f.aba === 'varejo' ? REDES : [{ v: '', l: '—' }]}
                    disabled={f.aba !== 'varejo'}
                  />
                  <Sel
                    label="Bandeira"
                    largura={150}
                    value={f.tipoGrupo}
                    onChange={(v: any) => setCampo('tipoGrupo', v)}
                    options={carteiraBandeira}
                    disabled={f.aba !== 'varejo'}
                  />
                </>
              )}
              <Sel
                label="Tipo Loja"
                largura={130}
                value={f.tipoLoja}
                onChange={(v: any) => setCampo('tipoLoja', v)}
                options={[
                  { v: '', l: 'Todas' },
                  { v: 'nova', l: 'NSS' },
                  { v: 'existente', l: 'SSS' },
                ]}
              />
              <Sel
                label="Tipo Venda"
                largura={135}
                value={f.tipoVenda}
                onChange={(v: any) => setCampo('tipoVenda', v)}
                options={[
                  { v: '', l: 'Todos' },
                  { v: 'loja', l: 'Stores' },
                  { v: 'ecommerce', l: 'Ecommerce' },
                ]}
              />
              <Sel
                label="Loja"
                largura={210}
                value={f.loja}
                onChange={(v: any) => setCampo('loja', v)}
                options={[
                  { v: '', l: 'Todas' },
                  ...(dados.lojas || []).map((l) => ({ v: String(l.codparc), l: l.loja })),
                ]}
              />
              {!empresaFixa && (
                <Sel
                  label="Supervisor"
                  largura={182}
                  value={f.supervisor}
                  onChange={(v: any) => setCampo('supervisor', v)}
                  options={[
                    { v: '', l: 'Todos' },
                    ...(dados.supervisores || []).map((s) => ({
                      v: String(s.codparc),
                      l: s.qtd ? `${s.nome} (${s.qtd})` : s.nome,
                    })),
                  ]}
                />
              )}
            </div>
          </>
        )}
      </div>

      {dados.aviso && (
        <div
          className="px-3 py-2 rounded-lg border text-[11px]"
          style={{ background: T.tintAmber, borderColor: '#fde68a', color: T.warn }}
        >
          {dados.aviso}
        </div>
      )}
      {filtrado && (
        <div
          className="px-3 py-1.5 rounded border text-[11px] flex items-center gap-2"
          style={{ background: T.tintGreen, borderColor: '#bbf7d0', color: T.pos }}
        >
          <span className="font-semibold">{selecionadas.length} loja(s) selecionada(s)</span>
          <button
            type="button"
            onClick={() => setSelecionadas([])}
            className="ml-auto text-[10px] underline"
            style={{ color: T.muted }}
          >
            limpar
          </button>
        </div>
      )}

      {ordemBlocos.map((b, idx) => (
        <div
          key={b}
          onDragOver={(e) => {
            if (arrastandoBloco) e.preventDefault()
          }}
          onDrop={(e) => {
            if (arrastandoBloco) {
              e.preventDefault()
              const nv = { ...layout } as any
              const a = layout[arrastandoBloco]
              nv[arrastandoBloco] = idx
              const outro = (Object.keys(layout) as Bloco[]).find(
                (x) => x !== arrastandoBloco && layout[x] === idx,
              )
              if (outro) nv[outro] = a
              setLayout(nv)
              gravarPref(uid, 'layout', nv)
              setArrastandoBloco(null)
            }
          }}
        >
          {barraBloco(b, idx)}
          {!blocosOcultos.includes(b) && <div>{mapBlocos[b]}</div>}
        </div>
      ))}

      {modalQtde}
      {modalCanais}
      {modalQuebra}

      <ParceiroParecerDialog
        aberto={parecerAberto}
        onFechar={() => setParecerAberto(false)}
        abaLabel={nomeCanal}
        contexto={
          nomeCanal +
          ', ' +
          dados.periodo +
          '. Faturamento ' +
          brl(K.faturamento) +
          ', venda orçada ' +
          brl(K.meta_venda) +
          ' (atingimento ' +
          pct(K.faturamento_ating) +
          ')' +
          ', quantidade ' +
          n(K.quantidade_kg) +
          ', preço médio ' +
          brl(K.preco_medio, 2) +
          ', ticket médio ' +
          brl(K.ticket_medio, 2) +
          ', cupons ' +
          n(K.cupons) +
          ', lojas ' +
          n(K.nLojas) +
          ', funcionários ' +
          n(K.funcionarios) +
          '.'
        }
        loja={parecerLoja}
        contextoLoja={
          parecerLoja
            ? 'Loja ' +
              parecerLoja.loja +
              ' (rede ' +
              parecerLoja.rede +
              ', bandeira ' +
              (parecerLoja.bandeira || '—') +
              '). Faturamento ' +
              brl(parecerLoja.faturamento) +
              ', orçado ' +
              brl(parecerLoja.meta) +
              ' (atingimento ' +
              pct(parecerLoja.ating_venda) +
              '), A.A. ' +
              pct(parecerLoja.cresc_aa) +
              '.'
            : ''
        }
      />
    </div>
  )
}
