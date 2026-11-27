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
import { cn } from '@/lib/utils'

/**
 * DESEMPENHO CASAFRUTI — CARDS + DETALHE POR GRUPO (27/11/2026)
 *
 * Origem: TGFCAB + TGFITE + TGFCUS (Sankhya nativo, nenhuma tabela AD_*).
 *
 * Regras do dono (27/11/2026):
 *  · Consolidado = SÓ LOJAS. O CD sai da grade e da composição dos cards
 *    (ele transfere, não vende a consumidor: distorcia ticket e CMV).
 *  · Cada card abre um detalhe POR GRUPO DE PRODUTOS com as colunas
 *    Mês · A.A · % var a.a · M.A · % var m.a.
 *  · A grade das lojas ganha a coluna M.A e uma linha de TOTAL no rodapé.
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
  preco_mes: number | null
  preco_aa: number | null
  preco_ma: number | null
  preco_var_aa: number | null
  preco_var_ma: number | null
  qtd_mes: number
  qtd_aa: number
  qtd_ma: number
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

/**
 * CARD — altura uniforme e sem corte.
 *
 * ITEM 0 DO DONO: "com exibição em 5 colunas com tamanhos iguais e
 * proporcionais, corrigindo qualquer corte de exibição dos dados".
 * Por isso: `h-full` + `flex flex-col` + valor com `break-words` e corpo
 * mínimo, para o texto longo encolher em vez de vazar do card.
 */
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

      {/* valor: cresce, quebra linha se necessário — nunca corta */}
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
  /**
   * Slot para os cards operacionais (Inventário, Estoques, Perdas, Consumo).
   *
   * ITEM 0 DO DONO: eles saíram do rodapé e passaram a ficar JUNTO dos cards
   * de faturamento/CMV no topo. Em vez de cada um renderizar a própria grade
   * (o que desalinharia as colunas), a página passa um único bloco e ele é
   * injetado aqui — logo abaixo dos KPIs e acima da grade de lojas.
   */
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

  // totais da grade (item 6b: linha de consolidado no rodapé)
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
      {/* ---- 5 CARDS EM UMA LINHA (item 0) ---- */}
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

      {/* CARDS OPERACIONAIS — injetados pela página, na mesma faixa do topo */}
      {cardsExtra && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 items-stretch">
          {cardsExtra}
        </div>
      )}

      {/* faixa de escopo (CD informativo, NUNCA somado) */}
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

      {/* ---- GRADE: SÓ LOJAS, com M.A e TOTAL ---- */}
      {lojas.length > 0 && (
        <div
          className="bg-white rounded-xl border overflow-hidden"
          style={{ borderColor: '#e5e7eb' }}
        >
          <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
            <thead className="bg-gray-50">
              <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                <th
                  className="text-left px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '5%' }}
                >
                  Cód
                </th>
                <th
                  className="text-left px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '21%' }}
                >
                  Loja
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '11%' }}
                >
                  Faturamento
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '11%' }}
                >
                  Fatur. M.A
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '8%' }}
                >
                  Cupons
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '8%' }}
                >
                  Cup. M.A
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  Ticket
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  Ticket M.A
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '7%' }}
                >
                  CMV
                </th>
                <th
                  className="text-right px-1.5 py-2 font-semibold text-gray-600"
                  style={{ width: '7%' }}
                >
                  CMV M.A
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '4%' }}
                >
                  A.A
                </th>
              </tr>
            </thead>
            <tbody>
              {lojas.map((l) => (
                <tr key={l.codemp} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td className="px-2 py-1.5 text-gray-500 tabular-nums">{l.codemp}</td>
                  <td className="px-2 py-1.5 text-gray-900 font-medium truncate" title={l.loja}>
                    {l.loja}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-800">
                    {brl(l.faturamento)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-500">
                    {brl(l.faturamento_ma)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-600">
                    {num(l.cupons)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-500">
                    {num(l.cupons_ma)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-600">
                    {brl(l.ticket_medio)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-500">
                    {brl(l.ticket_ma)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-700">
                    {pctTxt(l.cmv_parcial)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums text-gray-500">
                    {pctTxt(l.cmv_ma)}
                  </td>
                  <td
                    className="px-2 py-1.5 text-right tabular-nums font-semibold text-[10.5px]"
                    style={{
                      color:
                        l.cresc_aa === null ? '#9ca3af' : l.cresc_aa >= 0 ? '#047857' : '#b91c1c',
                    }}
                  >
                    {varTxt(l.cresc_aa)}
                  </td>
                </tr>
              ))}
            </tbody>
            {/* ITEM 6b: linha de TOTAL (consolidado das lojas) */}
            <tfoot>
              <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700" colSpan={2}>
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
            </tfoot>
          </table>
        </div>
      )}

      <div className="text-[10px] text-gray-400">
        Fonte: TGFCAB.VLRNOTA · TGFITE.QTDNEG · TGFCUS.CUSMED — sem tabelas AD_*. Grade e cards
        somente lojas (TOP 1154); o CD fica fora dos totais.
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
  /**
   * NÍVEL 1 = GRUPO PAI (item do dono 27/11/2026).
   *
   * O detalhe começa nos grupos PAI (HORTIFRUTI, PRÁTICOS, JARDIM…) buscados
   * de /casafruti/grupos-arvore?nivel=pai. O duplo clique no pai carrega os
   * FILHOS; o duplo clique no filho carrega os PRODUTOS (painel de baixo).
   */
  const [nivel1, setNivel1] = useState<GrupoDes[] | null>(null)
  const [carregandoN1, setCarregandoN1] = useState(true)
  const [erroN1, setErroN1] = useState('')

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
  const [telaCheia, setTelaCheia] = useState(false)
  const meta = META_DETALHE[tipo]

  // ITEM 3 DO DONO: duplo clique num grupo abre "produtos do grupo" com as
  // MESMAS colunas (Mês · A.A · % var a.a · M.A · % var m.a).
  const [grupoAberto, setGrupoAberto] = useState<GrupoDes | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [erroProd, setErroProd] = useState('')

  /**
   * DOIS NÍVEIS (27/11/2026)
   *
   * O dono pediu: nível 1 = grupo PAI; duplo clique no pai abre os FILHOS com
   * as mesmas colunas; duplo clique no filho abre os PRODUTOS.
   *
   * `subAberto` guarda o pai cujos filhos estão à vista. A tabela principal
   * mostra os filhos quando há um pai aberto, e o painel de baixo mostra os
   * produtos quando há um filho aberto.
   */
  const [paiAberto, setPaiAberto] = useState<GrupoDes | null>(null)
  const [subgrupos, setSubgrupos] = useState<GrupoDes[] | null>(null)
  const [carregandoSub, setCarregandoSub] = useState(false)
  const [erroSub, setErroSub] = useState('')

  const abrirSubgrupos = async (g: GrupoDes) => {
    // se já está aberto, fecha (volta ao nível 1)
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
        `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=filho&pai=${
          g.codgrupo
        }&tipo=${tipo}`,
        { method: 'GET' },
      )) as any
      setSubgrupos(r?.grupos || [])
    } catch (e: any) {
      setErroSub(e?.message || String(e))
    } finally {
      setCarregandoSub(false)
    }
  }

  const abrirGrupo = async (g: GrupoDes) => {
    setGrupoAberto(g)
    setProdutos(null)
    setErroProd('')
    setCarregandoProd(true)
    try {
      const r = (await pb.send(
        // Rota PRÓPRIA (27/11/2026): a consulta de produtos dentro do hook de
        // desempenho rodava depois das 92 agregações (~111 s) e estourava os
        // 120 s. Aqui ela faz só as 3 janelas de 1 mês.
        `/backend/v1/casafruti/grupo-produtos?ano=${ano}&mes=${mes}&grupo=${
          g.codgrupo
        }&tipo=${tipo}`,
        { method: 'GET' },
      )) as any
      setProdutos(r?.produtos || [])
    } catch (e: any) {
      setErroProd(e?.message || String(e))
    } finally {
      setCarregandoProd(false)
    }
  }

  /**
   * Cada métrica lê os campos certos do grupo.
   *
   * CUPONS ficou de fora do SQL por grupo de propósito: o cupom é da NOTA,
   * não do produto — um mesmo cupom traz vários grupos. Somar cupom por grupo
   * multiplicaria o número. Aqui os cupons vêm rateados pelo faturamento do
   * grupo sobre o total (proporção de participação), e a tela avisa isso no
   * rodapé. É a única leitura honesta para "cupons por grupo".
   */
  // lista ativa: os PAIS, ou os FILHOS quando um pai está aberto
  const listaAtiva: GrupoDes[] = paiAberto ? subgrupos || [] : nivel1 || []

  const totalFatMes = listaAtiva.reduce((a, g) => a + (g.faturamento_mes || 0), 0)
  const totalFatAA = listaAtiva.reduce((a, g) => a + (g.faturamento_aa || 0), 0)
  const totalFatMA = listaAtiva.reduce((a, g) => a + (g.faturamento_ma || 0), 0)

  /**
   * % DE PARTICIPAÇÃO NAS VENDAS
   *
   * Sempre sobre FATURAMENTO (a venda), qualquer que seja o card aberto — a
   * participação é uma medida de mix, não da métrica escolhida.
   *
   * No nível PAI: o grupo ÷ faturamento total das lojas no mês.
   * No nível FILHO: o subgrupo ÷ faturamento do grupo PAI aberto. Comparar o
   * filho com a rede inteira daria números de 0,1% que não ajudam a decidir
   * nada; contra o pai, vê-se o peso real de cada família.
   */
  const pctPart = (g: GrupoDes) => {
    const base = paiAberto
      ? (subgrupos || []).reduce((a, x) => a + (x.faturamento_mes || 0), 0)
      : (nivel1 || []).reduce((a, x) => a + (x.faturamento_mes || 0), 0)
    if (!base) return '—'
    const v = ((g.faturamento_mes || 0) / base) * 100
    return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'
  }

  const linha = (g: GrupoDes) => {
    if (tipo === 'faturamento') {
      return {
        mes: g.faturamento_mes,
        aa: g.faturamento_aa,
        ma: g.faturamento_ma,
        vAA: g.var_aa,
        vMA: g.var_ma,
      }
    }
    if (tipo === 'cmv') {
      return { mes: g.cmv_mes, aa: g.cmv_aa, ma: g.cmv_ma, vAA: g.cmv_var_aa, vMA: g.cmv_var_ma }
    }
    if (tipo === 'ticket') {
      // Ticket do grupo = faturamento do grupo ÷ notas que contêm o grupo.
      // Vem calculado do backend (campos ticket_*), não é estimativa.
      return {
        mes: g.ticket_mes,
        aa: g.ticket_aa,
        ma: g.ticket_ma,
        vAA: g.ticket_var_aa,
        vMA: g.ticket_var_ma,
      }
    }
    if (tipo === 'preco') {
      return {
        mes: g.preco_mes,
        aa: g.preco_aa,
        ma: g.preco_ma,
        vAA: g.preco_var_aa,
        vMA: g.preco_var_ma,
      }
    }
    // cupons: notas distintas que contêm o grupo (campo do backend)
    return {
      mes: g.cupons_mes,
      aa: g.cupons_aa,
      ma: g.cupons_ma,
      vAA: g.cupons_var_aa,
      vMA: g.cupons_var_ma,
    }
  }

  const fmt = (v: number | null | undefined) => {
    if (v === null || v === undefined) return '—'
    if (meta.fmt === 'moeda') return brl(v)
    if (meta.fmt === 'pct') return pctTxt(v)
    return num(v)
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
      onClick={onFechar}
    >
      <div
        className={cn(
          'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
          telaCheia ? 'max-w-none h-screen rounded-none' : 'max-w-[1200px] max-h-[88vh] rounded-lg',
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
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-[11.5px]" style={{ tableLayout: 'fixed' }}>
            <thead className="sticky top-0 bg-gray-50">
              <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                <th
                  className="text-left px-3 py-2 font-semibold text-gray-600"
                  style={{ width: '26%' }}
                >
                  {paiAberto ? 'Subgrupo' : 'Grupo pai de produtos'}
                </th>
                {/* PARTICIPAÇÃO (27/11/2026): quanto este grupo representa do
                    faturamento das LOJAS no mês — igual em todos os cards,
                    porque a base é sempre a venda. No nível filho, o % é
                    sobre o total do grupo PAI aberto, não sobre a rede: é
                    assim que se vê o peso de cada subgrupo dentro da família. */}
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '8%' }}
                  title={
                    paiAberto
                      ? 'Participação do subgrupo no faturamento do grupo pai'
                      : 'Participação do grupo no faturamento das lojas'
                  }
                >
                  % Part.
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '13%' }}
                >
                  {meta.cMes}
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '14%' }}
                >
                  {meta.cAA}
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  % var a.a
                </th>
                <th
                  className="text-right px-2 py-2 font-semibold text-gray-600"
                  style={{ width: '14%' }}
                >
                  {meta.cMA}
                </th>
                <th
                  className="text-right px-3 py-2 font-semibold text-gray-600"
                  style={{ width: '9%' }}
                >
                  % var m.a
                </th>
              </tr>
            </thead>
            <tbody>
              {(paiAberto ? subgrupos || [] : nivel1 || []).map((g) => {
                const r = linha(g)
                return (
                  <tr
                    key={String(g.codgrupo)}
                    style={{ borderBottom: '1px solid #f9fafb', cursor: 'pointer' }}
                    className="hover:bg-blue-50"
                    onDoubleClick={() => {
                      // nível 1 (pai) → abre subgrupos; nível filho → produtos
                      if (paiAberto) void abrirGrupo(g)
                      else void abrirSubgrupos(g)
                    }}
                    title={
                      paiAberto
                        ? 'Duplo clique para ver os produtos do subgrupo'
                        : 'Duplo clique para ver os subgrupos deste grupo'
                    }
                  >
                    <td className="px-3 py-1.5 text-gray-900 truncate" title={g.grupo}>
                      {g.grupo}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">
                      {pctPart(g)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-gray-900">
                      {fmt(r.mes)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">
                      {fmt(r.aa)}
                    </td>
                    <td
                      className="px-2 py-1.5 text-right tabular-nums font-semibold"
                      style={{ color: (r.vAA || 0) >= 0 ? '#047857' : '#b91c1c' }}
                    >
                      {varTxt(r.vAA)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">
                      {fmt(r.ma)}
                    </td>
                    <td
                      className="px-3 py-1.5 text-right tabular-nums font-semibold"
                      style={{ color: (r.vMA || 0) >= 0 ? '#047857' : '#b91c1c' }}
                    >
                      {varTxt(r.vMA)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                <td className="px-3 py-2 font-bold text-gray-700">
                  TOTAL ({(paiAberto ? subgrupos || [] : nivel1 || []).length}{' '}
                  {paiAberto ? 'subgrupos' : 'grupos'})
                </td>
                <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                  {paiAberto ? '100,00%' : '100,00%'}
                </td>
                <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                  {tipo === 'faturamento'
                    ? brl(totalFatMes)
                    : tipo === 'preco'
                      ? brl(
                          totalFatMes /
                            Math.max(
                              1,
                              listaAtiva.reduce((a, g) => a + g.qtd_mes, 0),
                            ),
                        )
                      : '—'}
                </td>
                <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                  {tipo === 'faturamento'
                    ? brl(totalFatAA)
                    : tipo === 'preco'
                      ? brl(
                          totalFatAA /
                            Math.max(
                              1,
                              listaAtiva.reduce((a, g) => a + g.qtd_aa, 0),
                            ),
                        )
                      : '—'}
                </td>
                <td className="px-2 py-2" />
                <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                  {tipo === 'faturamento'
                    ? brl(totalFatMA)
                    : tipo === 'preco'
                      ? brl(
                          totalFatMA /
                            Math.max(
                              1,
                              listaAtiva.reduce((a, g) => a + g.qtd_ma, 0),
                            ),
                        )
                      : '—'}
                </td>
                <td className="px-3 py-2" />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* ---- PRODUTOS DO GRUPO (duplo clique) ---- */}
        {grupoAberto && (
          <div
            className="border-t px-4 py-3 shrink-0 max-h-[46%] overflow-auto"
            style={{ borderColor: '#e5e7eb', background: '#fbfcfd' }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="text-[12px] font-bold text-gray-900">
                Produtos do grupo · {grupoAberto.grupo}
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

            {carregandoProd && (
              <div className="flex items-center gap-2 py-4 text-[11px] text-gray-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Carregando produtos do grupo…
              </div>
            )}

            {erroProd && <div className="text-[11px] text-red-700 py-1">{erroProd}</div>}

            {!carregandoProd && produtos && (
              <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                <thead className="sticky top-0 bg-gray-50">
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <th
                      className="text-left px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '30%' }}
                    >
                      Produto
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '14%' }}
                    >
                      {meta.cMes}
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '14%' }}
                    >
                      {meta.cAA}
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '9%' }}
                    >
                      % var a.a
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '14%' }}
                    >
                      {meta.cMA}
                    </th>
                    <th
                      className="text-right px-3 py-1.5 font-semibold text-gray-600"
                      style={{ width: '9%' }}
                    >
                      % var m.a
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {produtos.map((p: any) => {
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
                          className="px-3 py-1 text-right tabular-nums font-semibold"
                          style={{ color: (r.vMA || 0) >= 0 ? '#047857' : '#b91c1c' }}
                        >
                          {varTxt(r.vMA)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <span>
            Fonte: TGFCAB + TGFITE + TGFCUS · TOP 1154 (lojas) · sem AD_* · duplo clique num grupo
            mostra os produtos
          </span>
          {tipo === 'cupons' && (
            <span className="text-amber-700">
              Cupons: a nota consolida vários grupos — o valor é rateado pela participação no
              faturamento.
            </span>
          )}
          {tipo === 'ticket' && (
            <span className="text-amber-700">
              Ticket por grupo exibido pelo preço médio do grupo (não há cupom por grupo).
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
