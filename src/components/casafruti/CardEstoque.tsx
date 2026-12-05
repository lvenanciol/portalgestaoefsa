import { useEffect, useMemo, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  Boxes,
  CalendarDays,
  Search,
  SlidersHorizontal,
  ArrowLeft,
  PackageX,
  PackageMinus,
  PackagePlus,
  PackageCheck,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'

/**
 * CARD + DETALHE DE ESTOQUES — CASAFRUTI (D176, 27/11/2026)
 *
 * Critérios definidos pelo dono:
 *  · Cada EMPRESA (CODEMP) é uma loja. ADM's fora; CD's participam.
 *  · O período do inventário é o ÚLTIMO de cada loja (pode estar fora do mês).
 *  · Ao clicar no card, o usuário INFORMA os parâmetros antes de consultar:
 *      - Cobertura (dias) — OBRIGATÓRIA, padrão 0 (0 = não corta)
 *      - Vendas de/até   — padrão últimos 30 dias
 *      - Compras de/até  — padrão últimos 30 dias
 *  · O filtro SEMPRE corta: mostra produtos com dias de giro >= cobertura.
 *  · As 4 categorias da D176: Ruptura · Sem giro · Excesso · Normal.
 *
 * O detalhe por loja custa 12-14s (SNK_PRECO + CFSA por produto) e é
 * cacheado por (loja + inventário + parâmetros) no backend.
 */

interface LojaEst {
  codemp: number
  empresa: string
  data: string
  itens: number
  valor_estoque?: number | null
}

interface CatEst {
  itens: number
  valor: number
}

interface ResumoEst {
  itens: number
  valor_estoque: number
  ruptura: CatEst
  sem_giro: CatEst
  excesso: CatEst
  normal: CatEst
}

interface ItemEst {
  codprod: number
  descrprod: string
  /** grupo de produto (pai) — usado nos níveis 2 e 3 do drilldown */
  codgrupai?: number | null
  descrgrupai?: string
  /** subgrupo de produto — nível 3 */
  codgrupo?: number | null
  descrgrupo?: string
  qtd_sistema: number | null
  saldo: number | null
  custo: number | null
  preco: number | null
  qtd_vendas: number | null
  qtd_compras: number | null
  dias: number | null
  status: string
  valor_estoque: number | null
  perc_cmv: number | null
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const num = (v?: number | null, dec = 2) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

/** percentual com 2 casas — item i.3 (04/12/2026) */
const pct = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

/* `brlMil` já existe mais abaixo no arquivo — não declarar de novo */

const dtBr = (iso?: string | null) => {
  if (!iso) return '—'
  const p = String(iso).slice(0, 10).split('-')
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso
}

const hojeBr = () => {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}
const menosDiasBr = (dias: number) => {
  const d = new Date(Date.now() - dias * 86400000)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

/** moeda compacta — mesmo formato usado no card Inventário e no Despesas */
const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  const sinal = v < 0 ? '-' : ''
  if (abs >= 1_000_000)
    return `${sinal}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mi`
  if (abs >= 1_000)
    return `${sinal}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return `${sinal}R$ ${abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const CORES: Record<string, { bg: string; fg: string; icon: any; label: string }> = {
  RUPTURA: { bg: '#fef2f2', fg: '#b91c1c', icon: PackageX, label: 'Ruptura' },
  'SEM GIRO': { bg: '#fffbeb', fg: '#b45309', icon: PackageMinus, label: 'Sem giro' },
  EXCESSO: { bg: '#eff6ff', fg: '#1d4ed8', icon: PackagePlus, label: 'Excesso' },
  NORMAL: { bg: '#f0fdf4', fg: '#047857', icon: PackageCheck, label: 'Normal' },
}

export function CardEstoqueCasafruti({ ano, mes }: { ano: number; mes: number }) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [lojas, setLojas] = useState<LojaEst[]>([])
  const [ultima, setUltima] = useState<string | null>(null)
  const [adm, setAdm] = useState<string[]>([])
  const [aberto, setAberto] = useState(false)
  /**
   * VALOR DO ESTOQUE — itens a) e b) (02/12/2026)
   *
   * A rota `/casafruti/estoques` devolve hoje só a lista de lojas e a data do
   * inventário — NÃO devolve valor de estoque. Por isso os três valores nascem
   * `null` e o card mostra "—".
   *
   * Quando a rota passar a devolver (`valor_estoque`, `valor_estoque_ma`,
   * `valor_estoque_aa`), basta o `set` abaixo ler esses campos: o componente
   * já está pronto para exibir valor e as duas variações.
   */
  /**
   * TIPO DE ESTOQUE — item d (03/12/2026)
   * O checkbox escolhe a fonte:
   *   · 'inventario' → TGFCTE, último inventário do mês filtrado (padrão)
   *   · 'atual'      → TGFEST, saldo atual do ERP
   */
  const [tipoEstoque, setTipoEstoque] = useState<'inventario' | 'atual'>('inventario')
  /** quando o mês filtrado não tem contagem, o backend devolve de onde veio */
  const [estoqueFallback, setEstoqueFallback] = useState<{ ano: number; mes: number } | null>(null)
  const [detalhePorEmp, setDetalhePorEmp] = useState<Record<string, any>>({})
  const [estoqueAtual, setEstoqueAtual] = useState<number | null>(null)
  const [estoqueMA, setEstoqueMA] = useState<number | null>(null)
  const [estoqueAA, setEstoqueAA] = useState<number | null>(null)
  const [varVarMA, setVarVarMA] = useState<number | null>(null)
  const [varVarAA, setVarVarAA] = useState<number | null>(null)
  /**
   * M.A E A.A POR LOJA — item i1 (05/12/2026)
   * Declarados AQUI, antes do `useEffect` que os alimenta. Antes estavam
   * depois do efeito: `setValoresMA` chegava como TDZ e o build acusava
   * "Cannot find name".
   */
  const [valoresMA, setValoresMA] = useState<Record<string, number | null>>({})
  const [valoresAA, setValoresAA] = useState<Record<string, number | null>>({})

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await pb.send(
          `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=${tipoEstoque}`,
          { method: 'GET' },
        )) as any
        if (!vivo) return
        setLojas(r?.empresas || [])
        setDetalhePorEmp(r?.valor_estoque_por_empresa_detalhe || {})
        setValoresMA(r?.valor_estoque_por_empresa_ma || {})
        setValoresAA(r?.valor_estoque_por_empresa_aa || {})
        setUltima(r?.ultima_data || null)
        setAdm(r?.adm_ignoradas || [])
        /**
         * VALOR DE ESTOQUE — item e (03/12/2026)
         * A rota agora devolve `valor_estoque` (TGFEST × CUSSEMICM) mais os
         * períodos de comparação. Antes estes campos não existiam e o card
         * mostrava "—".
         */
        setEstoqueFallback(r?.estoque_fallback || null)
        setEstoqueAtual(typeof r?.valor_estoque === 'number' ? r.valor_estoque : null)
        setEstoqueMA(typeof r?.valor_estoque_ma === 'number' ? r.valor_estoque_ma : null)
        setEstoqueAA(typeof r?.valor_estoque_aa === 'number' ? r.valor_estoque_aa : null)
        setVarVarMA(typeof r?.var_estoque_ma === 'number' ? r.var_estoque_ma : null)
        setVarVarAA(typeof r?.var_estoque_aa === 'number' ? r.var_estoque_aa : null)
      } catch (e: any) {
        if (vivo) setErro(e?.message || String(e))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes, tipoEstoque])

  if (carregando)
    return (
      <div className="bg-white rounded-xl border p-5" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-center gap-2 text-gray-500 text-[12px]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando as lojas…
        </div>
      </div>
    )

  if (erro)
    return (
      <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
        <div className="flex items-start gap-2 text-[12px] text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>Estoques: {erro}</span>
        </div>
      </div>
    )

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="w-full text-left bg-white rounded-xl border p-3 h-full min-h-[104px] flex flex-col hover:shadow-md transition-shadow"
        style={{ borderColor: '#e5e7eb' }}
      >
        <div className="flex items-start gap-1.5 min-w-0">
          <span
            className="inline-flex items-center justify-center h-7 w-7 rounded-md shrink-0"
            style={{ background: '#eff6ff', color: '#1d4ed8' }}
          >
            <Boxes className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11.5px] font-bold text-gray-900 leading-tight">Estoques</div>
            <div className="text-[9.5px] text-gray-500 leading-tight">
              {lojas.length} lojas
              {ultima ? ` · ${dtBr(ultima)}` : ''}
            </div>
          </div>
        </div>
        {/**
         * VALOR DO ESTOQUE + M.A + A.A — itens a) e b) (02/12/2026)
         * ========================================================
         * O DONO: "o card Estoque deve exibir o valor de estoque do mês
         * filtrado; no canto inferior esquerdo o valor e % variação M.A; no
         * canto inferior direito o valor e % variação A.A".
         *
         * Enquanto a consulta do valor de estoque não responde, mostro "—"
         * com o rótulo — nunca zero, que seria lido como "estoque zerado".
         */}
        <div className="mt-2 rounded-lg px-2 py-1.5" style={{ background: '#f8fafc' }}>
          <div className="text-[8px] font-semibold uppercase tracking-wide text-gray-500 leading-none">
            Valor do estoque
            <span className="ml-1 normal-case font-normal text-gray-400">
              ({tipoEstoque === 'atual' ? 'saldo atual' : 'último inventário'})
            </span>
          </div>
          <div className="text-[15px] font-bold text-gray-900 tabular-nums leading-tight mt-0.5">
            {estoqueAtual === null ? '—' : brlMil(estoqueAtual)}
          </div>
          {/**
           * AVISO DE FALLBACK — 03/12/2026
           * Quando o mês filtrado não tem contagem no TGFCTE, o valor exibido
           * é o do último inventário disponível. Dizer de QUAL mês ele é evita
           * a leitura "estoque caiu" quando na verdade o mês está em aberto.
           */}
          {tipoEstoque === 'inventario' && estoqueFallback && (
            <div className="text-[8px] leading-tight mt-0.5" style={{ color: '#b45309' }}>
              sem contagem no mês · exibindo {String(estoqueFallback.mes).padStart(2, '0')}/
              {estoqueFallback.ano}
            </div>
          )}
        </div>
        {/**
         * CHECKBOX "TIPO DE ESTOQUE" — item d (03/12/2026)
         * Escolhe entre o último inventário (TGFCTE) e o saldo atual (TGFEST).
         * `stopPropagation` é obrigatório: o card inteiro é um `<button>`, e
         * sem isso o clique no checkbox ABRIRIA o drilldown.
         */}
        <label
          className="mt-1.5 inline-flex items-center gap-1.5 text-[9.5px] text-gray-600 cursor-pointer"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={tipoEstoque === 'atual'}
            onChange={(e) => setTipoEstoque(e.target.checked ? 'atual' : 'inventario')}
            className="h-3 w-3"
            onClick={(e) => e.stopPropagation()}
          />
          Saldo atual (desmarcado = último inventário)
        </label>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <div className="rounded px-1.5 py-1" style={{ background: '#f9fafb' }}>
            <div className="text-[7.5px] font-semibold uppercase tracking-wide text-gray-500 leading-none">
              M.A
            </div>
            <div className="text-[9.5px] font-bold text-gray-800 tabular-nums leading-tight mt-0.5">
              {estoqueMA === null ? '—' : brlMil(estoqueMA)}
            </div>
            <div
              className="text-[9px] font-semibold tabular-nums leading-tight"
              style={{
                color: varVarMA === null ? '#9ca3af' : varVarMA >= 0 ? '#047857' : '#b91c1c',
              }}
            >
              {varVarMA === null ? '—' : (varVarMA >= 0 ? '+' : '') + varVarMA.toFixed(1) + '%'}
            </div>
          </div>
          <div className="rounded px-1.5 py-1" style={{ background: '#f9fafb' }}>
            <div className="text-[7.5px] font-semibold uppercase tracking-wide text-gray-500 leading-none">
              A.A
            </div>
            <div className="text-[9.5px] font-bold text-gray-800 tabular-nums leading-tight mt-0.5">
              {estoqueAA === null ? '—' : brlMil(estoqueAA)}
            </div>
            <div
              className="text-[9px] font-semibold tabular-nums leading-tight"
              style={{
                color: varVarAA === null ? '#9ca3af' : varVarAA >= 0 ? '#047857' : '#b91c1c',
              }}
            >
              {varVarAA === null ? '—' : (varVarAA >= 0 ? '+' : '') + varVarAA.toFixed(1) + '%'}
            </div>
          </div>
        </div>
      </button>

      {aberto && (
        <DetalheEstoque
          lojas={lojas}
          admIgnoradas={adm}
          onFechar={() => setAberto(false)}
          detalhePorEmp={detalhePorEmp}
          tipoEstoque={tipoEstoque}
        />
      )}
    </>
  )
}

function DetalheEstoque({
  lojas,
  admIgnoradas,
  onFechar,
  detalhePorEmp,
  tipoEstoque,
}: {
  lojas: LojaEst[]
  admIgnoradas: string[]
  onFechar: () => void
  /** valor/qtd/itens por loja — coluna "R$ Estoque" (item c) */
  detalhePorEmp: Record<string, any>
  /** fonte escolhida no card: último inventário ou saldo atual (item d) */
  tipoEstoque: 'inventario' | 'atual'
}) {
  const [telaCheia, setTelaCheia] = useState(false)

  // ---- parâmetros (obrigatórios antes de consultar) ----
  const [cobertura, setCobertura] = useState('0')
  const [vIni, setVIni] = useState(menosDiasBr(30))
  const [vFim, setVFim] = useState(hojeBr())
  const [cIni, setCIni] = useState(menosDiasBr(30))
  const [cFim, setCFim] = useState(hojeBr())
  const [erroParam, setErroParam] = useState('')

  // ---- resultado ----
  const [sel, setSel] = useState<LojaEst | null>(null)
  /**
   * NÍVEIS 2, 3 e 4 DO ESTOQUE — item i.3 (04/12/2026)
   * `filtroGrupo` = nível 2 escolhido; `filtroSubgrupo` = nível 3.
   * Nível 4 é quando os dois estão preenchidos.
   */
  const [filtroGrupo, setFiltroGrupo] = useState<{ cod: any; nome: string } | null>(null)
  const [filtroSubgrupo, setFiltroSubgrupo] = useState<{ cod: any; nome: string } | null>(null)
  /** filtro para ocultar produtos sem estoque — item i.4a */
  const [ocultarZerados, setOcultarZerados] = useState(false)
  const [resumo, setResumo] = useState<ResumoEst | null>(null)
  const [itens, setItens] = useState<ItemEst[] | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')
  const [busca, setBusca] = useState('')

  const consultar = async (l: LojaEst, cob: string) => {
    setErro('')
    setCarregando(true)
    setItens(null)
    setResumo(null)
    try {
      const qs = new URLSearchParams({
        empresa: String(l.codemp),
        cobertura: cob,
        vendas_ini: vIni,
        vendas_fim: vFim,
        compras_ini: cIni,
        compras_fim: cFim,
        /**
         * TIPO DE ESTOQUE REPASSADO AO DETALHE — item l.a (05/12/2026)
         * O card mandava `tipo_estoque`, mas esta chamada não repassava: o
         * detalhe caía sempre no inventário e o total não batia com o card
         * quando "saldo atual" estava marcado.
         */
        tipo_estoque: tipoEstoque,
      })
      const r = (await pb.send(`/backend/v1/casafruti/estoques?${qs.toString()}`, {
        method: 'GET',
      })) as any
      setResumo(r?.resumo || null)
      setItens(r?.itens || [])
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }

  const abrirLoja = (l: LojaEst) => {
    // validação: cobertura é obrigatória
    const cob = String(cobertura).trim()
    if (cob === '') {
      setErroParam('Informe os dias de cobertura (use 0 para não filtrar).')
      return
    }
    const n = parseInt(cob, 10)
    if (isNaN(n) || n < 0) {
      setErroParam('Cobertura inválida: informe um número de dias.')
      return
    }
    const rx = /^\d{2}\/\d{2}\/\d{4}$/
    if (!rx.test(vIni) || !rx.test(vFim) || !rx.test(cIni) || !rx.test(cFim)) {
      setErroParam('Datas devem estar no formato DD/MM/AAAA.')
      return
    }
    setErroParam('')
    setFiltroStatus('')
    setBusca('')
    setSel(l)
    void consultar(l, cob)
  }

  const aplicarNovamente = () => {
    if (!sel) return
    const n = parseInt(String(cobertura), 10)
    if (isNaN(n) || n < 0) {
      setErroParam('Cobertura inválida: informe um número de dias.')
      return
    }
    setErroParam('')
    void consultar(sel, String(n))
  }

  const visiveis = (itens || [])
    .filter((i) => (filtroStatus ? i.status === filtroStatus : true))
    .filter((i) => (ocultarZerados ? (Number(i.saldo) || 0) !== 0 : true))
    .filter((i) =>
      busca
        ? String(i.descrprod || '')
            .toLowerCase()
            .includes(busca.toLowerCase())
        : true,
    )

  /**
   * ÁRVORE DE 4 NÍVEIS DO ESTOQUE — item i.3 (04/12/2026)
   * =====================================================
   * Nível 1 = loja · 2 = grupo · 3 = subgrupo · 4 = produto.
   * O backend já manda `codgrupai`/`descrgrupai` e `codgrupo`/`descrgrupo`
   * em cada item — agregação em memória, sem consulta nova.
   *
   * Soma só o que é ADITIVO (valor, saldo, custo, vendas). Preço e % CMV
   * saem de razão, nunca de média de médias.
   */
  const nivelInterno = filtroGrupo ? (filtroSubgrupo ? 4 : 3) : 2

  const linhasAgrupadas = useMemo(() => {
    if (!sel) return [] as any[]
    /**
     * NÍVEL 4 — só os produtos do subgrupo aberto (item i.4b/05-12).
     * Antes devolvia TODOS os itens da loja: o produto exibido vinha de
     * qualquer subgrupo, não do escolhido.
     */
    if (nivelInterno === 4) {
      return (visiveis as any[]).filter(
        (it) => !filtroSubgrupo || String(it.codgrupo) === String(filtroSubgrupo.cod),
      )
    }

    const porGrupai = nivelInterno === 2
    const acc: Record<string, any> = {}
    for (const it of visiveis) {
      /**
       * FILTRO PELO GRUPO ESCOLHIDO — item i.4b (05/12/2026)
       * ===================================================
       * O DONO: "ao clicar no grupo de produtos está exibindo subgrupos
       * incorretos".
       *
       * CAUSA: `filtroGrupo` era gravado no clique mas NUNCA aplicado. O
       * nível 3 agregava por `codgrupo` sobre TODOS os itens da loja e
       * mostrava subgrupos de MERCEARIA, HORTIFRUTI, AÇOUGUE ao mesmo tempo.
       *
       * Agora só entram itens cujo `codgrupai` é o grupo aberto.
       */
      if (nivelInterno === 3 && filtroGrupo && String(it.codgrupai) !== String(filtroGrupo.cod)) {
        continue
      }
      const cod = porGrupai ? it.codgrupai : it.codgrupo
      const nome = porGrupai ? it.descrgrupai : it.descrgrupo
      const k = String(cod ?? 'sem')
      if (!acc[k]) {
        acc[k] = {
          chave: k,
          cod,
          nome: nome || '(sem grupo)',
          itens: 0,
          saldo: 0,
          valor_estoque: 0,
          custoTotal: 0,
          qtd_vendas: 0,
        }
      }
      const a = acc[k]
      a.itens += 1
      a.saldo += Number(it.saldo) || 0
      a.valor_estoque += Number(it.valor_estoque) || 0
      a.custoTotal += (Number(it.custo) || 0) * (Number(it.saldo) || 0)
      a.qtd_vendas += Number(it.qtd_vendas) || 0
    }
    const out = Object.keys(acc).map((k) => {
      const a = acc[k]
      return {
        ...a,
        custo_medio: a.saldo ? a.custoTotal / a.saldo : null,
        perc_cmv: a.valor_estoque
          ? Math.round((a.custoTotal / a.valor_estoque) * 10000) / 100
          : null,
      }
    })
    out.sort((x, y) => y.valor_estoque - x.valor_estoque)
    return out
  }, [sel, visiveis, nivelInterno, filtroGrupo, filtroSubgrupo])

  /** totalizador do rodapé fixo — item i.4c */
  const totaisNivel = useMemo(() => {
    const arr = linhasAgrupadas as any[]
    let saldo = 0
    let valor = 0
    let custo = 0
    let qtdV = 0
    for (const x of arr) {
      saldo += Number(x.saldo) || 0
      valor += Number(x.valor_estoque) || 0
      custo +=
        nivelInterno === 4
          ? (Number(x.custo) || 0) * (Number(x.saldo) || 0)
          : Number(x.custoTotal) || 0
      qtdV += Number(x.qtd_vendas) || 0
    }
    return { saldo, valor, custoMedio: saldo ? custo / saldo : null, qtde: arr.length }
  }, [linhasAgrupadas, nivelInterno])

  /**
   * TELA CHEIA OPACA — item 3a/3b/3c (02/12/2026)
   * Mesma correção do Inventário: fundo branco opaco cobrindo a viewport,
   * para a tela anterior não parecer "processando junto".
   */
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-white" role="dialog" aria-modal="true">
      <div className="w-full h-full flex flex-col bg-white overflow-hidden">
        {/* -------- CABEÇALHO + PARÂMETROS -------- */}
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <Boxes className="h-4 w-4" style={{ color: '#1d4ed8' }} />
                Estoques — Casafruti
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {lojas.length} lojas · inventário mais recente de cada uma
                {admIgnoradas.length ? ` · ADM's fora: ${admIgnoradas.join(', ')}` : ''}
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

          {/* FAIXA DE PARÂMETROS */}
          <div
            className="mt-2.5 rounded-lg border px-3 py-2 flex flex-wrap items-end gap-x-3 gap-y-2"
            style={{ borderColor: '#e5e7eb', background: '#fafafa' }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-600">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Parâmetros
            </div>

            <label className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
                Cobertura (dias) *
              </span>
              <input
                type="number"
                min={0}
                value={cobertura}
                onChange={(e) => setCobertura(e.target.value)}
                className="h-7 w-24 px-2 rounded border text-[11px] tabular-nums"
                style={{ borderColor: '#d1d5db' }}
                title="Obrigatório. 0 = não filtra. O filtro mostra produtos com giro >= este número."
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
                Vendas de
              </span>
              <input
                value={vIni}
                onChange={(e) => setVIni(e.target.value)}
                className="h-7 w-24 px-2 rounded border text-[11px] tabular-nums"
                style={{ borderColor: '#d1d5db' }}
                placeholder="DD/MM/AAAA"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
                até
              </span>
              <input
                value={vFim}
                onChange={(e) => setVFim(e.target.value)}
                className="h-7 w-24 px-2 rounded border text-[11px] tabular-nums"
                style={{ borderColor: '#d1d5db' }}
                placeholder="DD/MM/AAAA"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
                Compras de
              </span>
              <input
                value={cIni}
                onChange={(e) => setCIni(e.target.value)}
                className="h-7 w-24 px-2 rounded border text-[11px] tabular-nums"
                style={{ borderColor: '#d1d5db' }}
                placeholder="DD/MM/AAAA"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
                até
              </span>
              <input
                value={cFim}
                onChange={(e) => setCFim(e.target.value)}
                className="h-7 w-24 px-2 rounded border text-[11px] tabular-nums"
                style={{ borderColor: '#d1d5db' }}
                placeholder="DD/MM/AAAA"
              />
            </label>

            {sel && (
              <button
                type="button"
                onClick={aplicarNovamente}
                className="h-7 px-2.5 rounded text-[11px] font-semibold text-white"
                style={{ background: '#1d4ed8' }}
              >
                Aplicar
              </button>
            )}
          </div>

          {erroParam && <div className="mt-1.5 text-[11px] text-red-700">{erroParam}</div>}

          {/* CONSOLIDADO DA LOJA ABERTA */}
          {resumo && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
              <span className="font-bold text-gray-900">{sel?.empresa}</span>
              <span className="text-gray-500">
                inventário {dtBr(sel?.data)} · {num(resumo.itens, 0)} itens ·{' '}
                <strong className="text-gray-800">{brl(resumo.valor_estoque)}</strong> em estoque
              </span>
              {(['RUPTURA', 'SEM GIRO', 'EXCESSO', 'NORMAL'] as const).map((k) => {
                const cfg = CORES[k]
                const valor = (resumo as any)[k === 'SEM GIRO' ? 'sem_giro' : k.toLowerCase()] as
                  | CatEst
                  | undefined
                const Icon = cfg.icon
                return (
                  <span key={k} className="inline-flex items-center gap-1">
                    <Icon className="h-3.5 w-3.5" style={{ color: cfg.fg }} />
                    <span className="text-gray-600">{cfg.label}:</span>
                    <strong className="tabular-nums" style={{ color: cfg.fg }}>
                      {num(valor?.itens || 0, 0)}
                    </strong>
                    <span className="text-gray-400 tabular-nums">{brl(valor?.valor || 0)}</span>
                  </span>
                )
              })}
            </div>
          )}
        </div>

        {/* -------- CORPO -------- */}
        <div className="flex-1 overflow-auto">
          {!sel && (
            <table className="w-full text-[11.5px]" style={{ tableLayout: 'fixed' }}>
              <thead className="sticky top-0 bg-gray-50">
                <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <th
                    className="text-left px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '6%' }}
                  >
                    Cód
                  </th>
                  <th
                    className="text-left px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '52%' }}
                  >
                    Loja
                  </th>
                  <th
                    className="text-center px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '16%' }}
                  >
                    Último inventário
                  </th>
                  <th
                    className="text-right px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '10%' }}
                  >
                    Itens
                  </th>
                  {/**
                   * COLUNA "R$ ESTOQUE" — item c (03/12/2026)
                   * À direita de "Itens", com o valor considerando o último
                   * inventário ou o saldo atual, conforme o checkbox.
                   */}
                  <th
                    className="text-right px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '12%' }}
                  >
                    R$ Estoque
                    <div className="text-[9px] font-normal text-gray-400 leading-none mt-0.5">
                      {tipoEstoque === 'atual' ? 'saldo atual' : 'últ. inventário'}
                    </div>
                  </th>
                  {/**
                   * COLUNAS M.A E A.A — item i1 (05/12/2026)
                   * O DONO: "incluir à direita de R$ Estoque colunas com os
                   * valores de R$ Estoque M.A, % Var M.A, R$ Estoque A.A e
                   * % Var A.A; remover a coluna Ação, pois clicar na linha já
                   * abre o detalhe".
                   */}
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '11%' }}
                  >
                    R$ Estoque M.A
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '9%' }}
                  >
                    % Var M.A
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '11%' }}
                  >
                    R$ Estoque A.A
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '9%' }}
                  >
                    % Var A.A
                  </th>
                </tr>
              </thead>
              <tbody>
                {lojas.map((l) => (
                  <tr
                    key={l.codemp}
                    className="hover:bg-gray-50 cursor-pointer"
                    style={{ borderBottom: '1px solid #f3f4f6' }}
                    onClick={() => abrirLoja(l)}
                  >
                    <td className="px-3 py-1.5 text-gray-500 tabular-nums">{l.codemp}</td>
                    <td className="px-2 py-1.5 text-gray-900 font-medium truncate">{l.empresa}</td>
                    <td className="px-2 py-1.5 text-center text-gray-600 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3 w-3 text-gray-400" />
                        {dtBr(l.data)}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">
                      {num(l.itens, 0)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums font-semibold text-gray-900">
                      {(() => {
                        const d = detalhePorEmp[String(l.codemp)]
                        if (!d || d.valor === null || d.valor === undefined) return '—'
                        return brlMil(d.valor)
                      })()}
                    </td>
                    {/**
                     * M.A E A.A POR LOJA — item i1 (05/12/2026)
                     * Vêm de `valor_estoque_por_empresa_ma/aa`, que a rota
                     * calcula com o custo na data. "—" quando não houver base
                     * (loja sem inventário no período comparado), nunca zero.
                     */}
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                      {(() => {
                        const v = (valoresMA[String(l.codemp)] ?? null) as number | null
                        return v === null ? '—' : brlMil(v)
                      })()}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {(() => {
                        const v = valoresMA[String(l.codemp)]
                        const cur = detalhePorEmp[String(l.codemp)]?.valor
                        if (v === null || v === undefined || !cur || !v) return '—'
                        const p = ((cur - v) / Math.abs(v)) * 100
                        return (
                          <span style={{ color: p >= 0 ? '#047857' : '#b91c1c' }}>
                            {(p >= 0 ? '+' : '') + p.toFixed(1).replace('.', ',') + '%'}
                          </span>
                        )
                      })()}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                      {(() => {
                        const v = (valoresAA[String(l.codemp)] ?? null) as number | null
                        return v === null ? '—' : brlMil(v)
                      })()}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {(() => {
                        const v = valoresAA[String(l.codemp)]
                        const cur = detalhePorEmp[String(l.codemp)]?.valor
                        if (v === null || v === undefined || !cur || !v) return '—'
                        const p = ((cur - v) / Math.abs(v)) * 100
                        return (
                          <span style={{ color: p >= 0 ? '#047857' : '#b91c1c' }}>
                            {(p >= 0 ? '+' : '') + p.toFixed(1).replace('.', ',') + '%'}
                          </span>
                        )
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
              {/**
               * RODAPÉ FIXO COM TOTAIS — item l2 (03/12/2026)
               * ============================================
               * O DONO: "exibir na tela nível 1 ao clicar no card, rodapé fixo
               * igual ao existente nas outras telas com rodapé para exibir
               * totais das colunas".
               *
               * As outras telas (faturamento, CMV, perdas) já têm o rodapé
               * TOTAL. Esta não tinha — o usuário via 11 lojas e não sabia o
               * total de itens nem o valor de estoque consolidado.
               */}
              <tfoot>
                <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                  <td className="px-3 py-2 text-[10.5px] font-bold text-gray-700">TOTAL</td>
                  <td className="px-2 py-2 text-[10.5px] font-semibold text-gray-700">
                    {lojas.length} lojas
                  </td>
                  <td className="px-2 py-2" />
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">
                    {num(
                      lojas.reduce((a, l) => a + (Number(l.itens) || 0), 0),
                      0,
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">
                    {brlMil(
                      lojas.reduce((a, l) => {
                        const d = detalhePorEmp[String(l.codemp)]
                        return a + (d && typeof d.valor === 'number' ? d.valor : 0)
                      }, 0),
                    )}
                  </td>
                  <td className="px-3 py-2" />
                </tr>
              </tfoot>
            </table>
          )}

          {sel && (
            <div className="p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => {
                    setSel(null)
                    setItens(null)
                    setResumo(null)
                    setBusca('')
                    setFiltroStatus('')
                  }}
                  className="h-7 px-2 rounded border text-[11px] text-gray-600 hover:bg-gray-50 inline-flex items-center gap-1"
                  style={{ borderColor: '#d1d5db' }}
                >
                  <ArrowLeft className="h-3 w-3" />
                  Voltar às lojas
                </button>

                <div className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="h-3 w-3 absolute left-2 top-2 text-gray-400" />
                    <input
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Buscar produto…"
                      className="h-7 pl-6 pr-2 rounded border text-[11px] w-52"
                      style={{ borderColor: '#d1d5db' }}
                    />
                  </div>
                  <select
                    value={filtroStatus}
                    onChange={(e) => setFiltroStatus(e.target.value)}
                    className="h-7 px-2 rounded border text-[11px]"
                    style={{ borderColor: '#d1d5db' }}
                  >
                    <option value="">Todos os status</option>
                    <option value="RUPTURA">Ruptura</option>
                    <option value="SEM GIRO">Sem giro</option>
                    <option value="EXCESSO">Excesso</option>
                    <option value="NORMAL">Normal</option>
                  </select>
                  <span className="text-[10.5px] text-gray-500 tabular-nums">
                    {num(visiveis.length, 0)} itens
                  </span>
                </div>
              </div>

              {carregando && (
                <div className="py-4">
                  {/* item 2.0 — nuvem de palavras durante a carga */}
                  {/**
                   * `DetalheEstoque` não recebe ano/mes — a nuvem usa a lista
                   * de lojas JÁ carregada pelo card, que está em `lojas`. É a
                   * mesma fonte que a tabela vai mostrar, então a nuvem conta
                   * a verdade sem consulta nova.
                   */}
                  <NuvemCarregando
                    ativo={carregando}
                    fonte={{
                      url: `/backend/v1/casafruti/estoques?empresa=${sel?.codemp || ''}&ano=0&mes=0`,
                      campo: 'empresa',
                      rotulo: 'Estoques · lojas em carregamento',
                    }}
                    /**
                     * NUVEM POR VALOR — item l4 (04/12/2026)
                     * A loja com o maior estoque fica com o hexágono maior.
                     */
                    palavrasValoradas={
                      /**
                       * NUVEM POR NÍVEL — item i2.3 (04/12/2026)
                       * nível 1 → lojas (R$ estoque)
                       * nível 2 → grupos de produto
                       * nível 3 → subgrupos
                       * nível 4 → produtos
                       * Cada um com o tamanho proporcional ao valor de estoque.
                       */
                      nivelInterno === 2 && filtroGrupo === null && sel
                        ? (linhasAgrupadas as any[]).map((g) => ({
                            texto: String(g.nome || ''),
                            valor: Number(g.valor_estoque) || 0,
                          }))
                        : nivelInterno === 3
                          ? (linhasAgrupadas as any[]).map((g) => ({
                              texto: String(g.nome || ''),
                              valor: Number(g.valor_estoque) || 0,
                            }))
                          : nivelInterno === 4
                            ? (visiveis as any[]).map((p) => ({
                                texto: String(p.descrprod || ''),
                                valor: Number(p.valor_estoque) || 0,
                              }))
                            : lojas.map((l: any) => ({
                                texto: String(l.empresa || ''),
                                valor: Number(l.valor ?? l.mes ?? 0),
                              }))
                    }
                  />
                  <div className="flex flex-col items-center gap-2 py-6 text-[12px] text-gray-500">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Calculando estoque, preço e giro…
                    <span className="text-[10.5px] text-gray-400">
                      A função de custo roda produto a produto — pode levar até 20s
                    </span>
                  </div>
                </div>
              )}

              {erro && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erro}
                </div>
              )}

              {/**
               * TRILHA DE NAVEGAÇÃO — item i.3 (04/12/2026)
               * loja › grupo › subgrupo. Cada nível é clicável e volta.
               */}
              {!carregando && itens && (
                <div className="flex items-center gap-2 flex-wrap text-[11px] mb-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroGrupo(null)
                      setFiltroSubgrupo(null)
                    }}
                    className="text-gray-600 hover:underline"
                  >
                    {sel?.empresa}
                  </button>
                  {filtroGrupo && (
                    <>
                      <span className="text-gray-300">›</span>
                      <button
                        type="button"
                        onClick={() => setFiltroSubgrupo(null)}
                        className={cn(
                          'hover:underline',
                          filtroSubgrupo ? 'text-gray-600' : 'font-semibold text-gray-900',
                        )}
                      >
                        {filtroGrupo.nome}
                      </button>
                    </>
                  )}
                  {filtroSubgrupo && (
                    <>
                      <span className="text-gray-300">›</span>
                      <span className="font-semibold text-gray-900">{filtroSubgrupo.nome}</span>
                    </>
                  )}
                  <label className="ml-auto flex items-center gap-1.5 text-[10.5px] text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ocultarZerados}
                      onChange={(e) => setOcultarZerados(e.target.checked)}
                      className="h-3 w-3"
                    />
                    Ocultar produtos sem estoque
                  </label>
                </div>
              )}

              {!carregando && itens && (
                <div className="overflow-auto">
                  <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                    <thead className="sticky top-0 bg-gray-50">
                      <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '5%' }}
                        >
                          Cód
                        </th>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '30%' }}
                        >
                          Produto
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '8%' }}
                        >
                          Saldo
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '7%' }}
                        >
                          Vendido
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '7%' }}
                        >
                          Custo
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '7%' }}
                        >
                          Preço
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '6%' }}
                        >
                          % CMV
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '7%' }}
                        >
                          Dias
                        </th>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '11%' }}
                        >
                          Status
                        </th>
                        <th
                          className="text-right px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '12%' }}
                        >
                          Valor estoque
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* NÍVEIS 2 E 3 — linhas agregadas por grupo/subgrupo */}
                      {nivelInterno !== 4 &&
                        (linhasAgrupadas as any[]).slice(0, 600).map((g) => (
                          <tr
                            key={g.chave}
                            style={{ borderBottom: '1px solid #f9fafb', cursor: 'pointer' }}
                            onClick={() =>
                              nivelInterno === 2
                                ? setFiltroGrupo({ cod: g.cod, nome: g.nome })
                                : setFiltroSubgrupo({ cod: g.cod, nome: g.nome })
                            }
                          >
                            <td className="px-2 py-1 text-gray-500 tabular-nums">{g.cod ?? '—'}</td>
                            <td className="px-2 py-1 text-gray-900 truncate font-semibold">
                              {g.nome}
                            </td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                              {num(g.saldo, 2)}
                            </td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-500">
                              {num(g.qtd_vendas, 0)}
                            </td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                              {g.custo_medio === null ? '—' : brl(g.custo_medio)}
                            </td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-400">—</td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                              {g.perc_cmv === null ? '—' : pct(g.perc_cmv)}
                            </td>
                            <td className="px-1 py-1 text-right tabular-nums text-gray-400">—</td>
                            <td className="px-2 py-1 text-gray-500 text-[10.5px]">
                              {g.itens} {g.itens === 1 ? 'item' : 'itens'}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums font-semibold text-gray-900">
                              {brl(g.valor_estoque)}
                            </td>
                          </tr>
                        ))}

                      {/* NÍVEL 4 — produtos */}
                      {nivelInterno === 4 &&
                        /**
                         * TODOS OS ITENS — item i.4a (05/12/2026)
                         * O DONO: "exibir todos os itens ao invés de somente
                         * 600". O corte em 600 escondia 4.109 produtos no CD.
                         *
                         * A busca e o filtro continuam valendo; o que sai é o
                         * limite fixo. Com o cabeçalho sticky e o rodapé fixo,
                         * rolar 4.700 linhas é aceitável.
                         */
                        visiveis.map((i) => {
                          const cfg = CORES[i.status] || CORES.NORMAL
                          return (
                            <tr key={i.codprod} style={{ borderBottom: '1px solid #f9fafb' }}>
                              <td className="px-2 py-1 text-gray-500 tabular-nums">{i.codprod}</td>
                              <td className="px-2 py-1 text-gray-900 truncate" title={i.descrprod}>
                                {i.descrprod}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                                {num(i.saldo, 0)}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                                {num(i.qtd_vendas, 0)}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                                {brl(i.custo)}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                                {brl(i.preco)}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                                {i.perc_cmv === null ? '—' : num(i.perc_cmv) + '%'}
                              </td>
                              <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                                {i.dias === null ? '—' : num(i.dias, 1)}
                              </td>
                              <td className="px-2 py-1">
                                <span
                                  className="inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold"
                                  style={{ background: cfg.bg, color: cfg.fg }}
                                >
                                  {cfg.label}
                                </span>
                              </td>
                              <td className="px-2 py-1 text-right tabular-nums text-gray-800">
                                {brl(i.valor_estoque)}
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                    {/**
                     * RODAPÉ TOTALIZADOR FIXO — item i.4c (04/12/2026)
                     * O DONO: "criar e fixar no rodapé da tela linha
                     * totalizadora das colunas".
                     *
                     * É `tfoot` com `sticky bottom-0`: acompanha a rolagem e
                     * para no fim. Soma valor/saldo (aditivos) e calcula o
                     * custo médio por razão — nunca média de médias.
                     */}
                    <tfoot className="sticky bottom-0 bg-white shadow-[0_-1px_0_#e5e7eb]">
                      <tr>
                        <td className="px-2 py-1.5 font-bold text-gray-700">TOTAL</td>
                        <td className="px-2 py-1.5 font-bold text-gray-700">
                          {totaisNivel.qtde}{' '}
                          {nivelInterno === 4
                            ? totaisNivel.qtde === 1
                              ? 'produto'
                              : 'produtos'
                            : nivelInterno === 3
                              ? totaisNivel.qtde === 1
                                ? 'subgrupo'
                                : 'subgrupos'
                              : totaisNivel.qtde === 1
                                ? 'grupo'
                                : 'grupos'}
                        </td>
                        <td className="px-1 py-1.5 text-right tabular-nums font-bold text-gray-900">
                          {num(totaisNivel.saldo, 2)}
                        </td>
                        <td className="px-1 py-1.5 text-right tabular-nums text-gray-400">—</td>
                        <td className="px-1 py-1.5 text-right tabular-nums font-bold text-gray-900">
                          {totaisNivel.custoMedio === null ? '—' : brl(totaisNivel.custoMedio)}
                        </td>
                        <td className="px-1 py-1.5 text-right tabular-nums text-gray-400">—</td>
                        <td className="px-1 py-1.5 text-right tabular-nums text-gray-400">—</td>
                        <td className="px-1 py-1.5 text-right tabular-nums text-gray-400">—</td>
                        <td className="px-2 py-1.5" />
                        <td className="px-2 py-1.5 text-right tabular-nums font-bold text-gray-900">
                          {brl(totaisNivel.valor)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  {visiveis.length > 600 && (
                    <div className="text-[10px] text-gray-400 py-2 text-center">
                      Mostrando 600 de {num(visiveis.length, 0)} — use a busca ou o filtro de
                      status.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <span>
            Fonte: Sankhya Casafruti · TGFCTE + TGFCAB/TGFITE · custo CFSA_GET_CUS_MED_SEM_ICMS
          </span>
          <span>Giro: lojas 1154 (cupom) · CD 1150/1557/1109 (transferência e consumo)</span>
        </div>
      </div>
    </div>
  )
}
