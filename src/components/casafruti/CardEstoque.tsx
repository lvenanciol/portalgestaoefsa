import { useEffect, useMemo, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  CalendarDays,
  PackageX,
  PackageMinus,
  PackagePlus,
  PackageCheck,
  Boxes,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'

/**
 * CARD ESTOQUE — CASAFRUTI
 * ========================
 * Níveis: 1 = loja · 2 = grupo de produtos · 3 = subgrupo · 4 = produto.
 * Itens desta rodada (05/12/2026):
 *   l.a   fonte do saldo segue `tipo_estoque` no card E no detalhe
 *   i1    colunas R$ Estoque M.A/% Var M.A e R$ Estoque A.A/% Var A.A
 *   i3    rótulo do custo corrigido para CFSA_GET_CUS_MED_SEM_ICMS
 *   i.4a  todos os itens (sem corte em 600)
 *   i.4b  nível 3 filtra pelo grupo aberto; nível 4 pelo subgrupo
 *   i.4c  rodapé totalizador fixo
 */

interface LojaEst {
  codemp: number
  empresa: string
  /**
   * A ROTA MANDA `ult_data` — não `data`. O front lia `l.data`, que nunca
   * existiu, então "Último inventário" saía vazio e o `data_ref` ia em branco
   * (o detalhe então escolhia a data sozinho e divergia do card).
   */
  ult_data?: string | null
  /** compatibilidade com o nome antigo */
  data?: string | null
  itens: number
}

interface CatEst {
  itens: number
  valor: number
}

interface ResumoEst {
  itens: number
  valor_estoque: number
  ruptura?: CatEst
  sem_giro?: CatEst
  excesso?: CatEst
  normal?: CatEst
}

interface ItemEst {
  codprod: number
  descrprod: string
  /** grupo de produto (pai) — níveis 2 e 3 */
  codgrupai?: number | null
  descrgrupai?: string
  /** subgrupo — nível 3 */
  codgrupo?: number | null
  descrgrupo?: string
  qtd_sistema: number | null
  saldo: number | null
  custo: number | null
  preco: number | null
  valor_estoque: number | null
  qtd_vendas: number | null
  status: string
  dias?: number | null
  perc_cmv?: number | null
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const num = (v?: number | null, dec = 2) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

/** percentual com 2 casas */
const pct = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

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
  const d = new Date()
  d.setDate(d.getDate() - dias)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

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

/**
 * VARIAÇÃO PERCENTUAL ENTRE DOIS PERÍODOS — 07/12/2026
 * ===================================================
 * Usada nas colunas "Var M.A" e "Var A.A" da tabela de lojas. Devolve `null`
 * quando falta um dos lados (nunca zero inventado).
 */
const varDe = (atual?: number | null, anterior?: number | null): number | null => {
  if (atual === null || atual === undefined) return null
  if (anterior === null || anterior === undefined || anterior === 0) return null
  return ((atual - anterior) / Math.abs(anterior)) * 100
}

const CORES: Record<string, { bg: string; fg: string; icon: any; label: string }> = {
  RUPTURA: { bg: '#fef2f2', fg: '#b91c1c', icon: PackageX, label: 'Ruptura' },
  'SEM GIRO': { bg: '#fffbeb', fg: '#b45309', icon: PackageMinus, label: 'Sem giro' },
  EXCESSO: { bg: '#eff6ff', fg: '#1d4ed8', icon: PackagePlus, label: 'Excesso' },
  NORMAL: { bg: '#f0fdf4', fg: '#047857', icon: PackageCheck, label: 'Normal' },
}

/**
 * DETALHE EM TELA CHEIA — aberto SÓ pelo clique no card
 * ====================================================
 * REGRESSÃO REINCIDENTE (corrigida 05/12 e de novo em 06/12): esta função já
 * foi o próprio `CardEstoqueCasafruti` e devolvia SEMPRE `fixed inset-0`.
 * Assim, ao abrir "Casafruti Gestão", o card de Estoques ocupava a tela toda
 * e escondia os outros 11 cards e a grade de lojas — o dono reportou duas
 * vezes, e a segunda vez aconteceu porque uma carga do arquivo desfez a
 * separação.
 *
 * REGRA PERMANENTE: um card da grade é SEMPRE um componente compacto. A tela
 * cheia é outro componente, renderizado só quando `aberto` é true. Este é o
 * padrão de `CardDespesas` (DetalheDespesas + botão).
 */
function DetalheEstoque({
  ano,
  mes,
  onFechar,
}: {
  ano: number
  mes: number
  onFechar: () => void
}) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [lojas, setLojas] = useState<LojaEst[]>([])
  const [ultima, setUltima] = useState<string | null>(null)
  const [adm, setAdm] = useState<string[]>([])
  const [telaCheia, setTelaCheia] = useState(false)
  const [tipoEstoque, setTipoEstoque] = useState<'inventario' | 'atual'>('inventario')
  const [estoqueFallback, setEstoqueFallback] = useState<{ ano: number; mes: number } | null>(null)
  const [detalhePorEmp, setDetalhePorEmp] = useState<Record<string, any>>({})
  const [estoqueAtual, setEstoqueAtual] = useState<number | null>(null)
  /** tamanho do estoque negativo no ERP — sinalizado no cabeçalho do detalhe */
  const [valorNegativo, setValorNegativo] = useState<number | null>(null)
  const [qtdNegativa, setQtdNegativa] = useState(0)
  const [estoqueMA, setEstoqueMA] = useState<number | null>(null)
  const [estoqueAA, setEstoqueAA] = useState<number | null>(null)
  const [varVarMA, setVarVarMA] = useState<number | null>(null)
  const [varVarAA, setVarVarAA] = useState<number | null>(null)
  /* M.A e A.A POR LOJA — item i1: declarados antes do efeito que os alimenta */
  const [valoresMA, setValoresMA] = useState<Record<string, number | null>>({})
  const [valoresAA, setValoresAA] = useState<Record<string, number | null>>({})
  /** por que M.A/A.A vêm "—" — mostrado no tooltip, nunca um número inventado */
  const [motivoMA, setMotivoMA] = useState<string>('')
  /**
   * SINALIZAÇÃO DO ESTOQUE — 07/12/2026
   * ===================================
   * REGRA DO DONO: "nunca esconder dado real para limpar a tela".
   * O backend passou a devolver POR QUE o total pode estar menor do que o
   * esperado. Sem exibir isso, eu só teria trocado um silêncio por outro:
   *   · semCusto   — produtos com quantidade e SEM custo no cadastro
   *                  (entram com valor 0 e puxam o total para baixo);
   *   · valorNeg   — R$ de estoque com quantidade negativa (no saldo atual,
   *                  é transferência lançada na origem e não baixada);
   *   · linhasNeg  — quantas linhas estão nessa situação.
   * Declarados ANTES do efeito que os alimenta (TDZ).
   */
  const [semCusto, setSemCusto] = useState(0)
  const [valorNeg, setValorNeg] = useState(0)
  const [linhasNeg, setLinhasNeg] = useState(0)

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
        setMotivoMA(String(r?.ma_aa_indisponivel || ''))
        setUltima(r?.ultima_data || null)
        setAdm(r?.adm_ignoradas || [])
        setEstoqueFallback(r?.estoque_fallback || null)
        setEstoqueAtual(typeof r?.valor_estoque === 'number' ? r.valor_estoque : null)
        setValorNegativo(typeof r?.valor_negativo === 'number' ? r.valor_negativo : null)
        setQtdNegativa(Number(r?.qtd_negativa) || 0)
        setEstoqueMA(typeof r?.valor_estoque_ma === 'number' ? r.valor_estoque_ma : null)
        setEstoqueAA(typeof r?.valor_estoque_aa === 'number' ? r.valor_estoque_aa : null)
        setVarVarMA(typeof r?.var_estoque_ma === 'number' ? r.var_estoque_ma : null)
        setVarVarAA(typeof r?.var_estoque_aa === 'number' ? r.var_estoque_aa : null)
        setSemCusto(Number(r?.linhas_sem_custo) || 0)
        setValorNeg(Number(r?.valor_negativo) || 0)
        setLinhasNeg(Number(r?.linhas_qtd_negativa) || 0)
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

  const [cobertura, setCobertura] = useState('0')
  const [vIni, setVIni] = useState(menosDiasBr(30))
  const [vFim, setVFim] = useState(hojeBr())
  const [cIni, setCIni] = useState(menosDiasBr(30))
  const [cFim, setCFim] = useState(hojeBr())
  const [erroParam, setErroParam] = useState('')

  const [sel, setSel] = useState<LojaEst | null>(null)
  const [filtroGrupo, setFiltroGrupo] = useState<{ cod: any; nome: string } | null>(null)
  const [filtroSubgrupo, setFiltroSubgrupo] = useState<{ cod: any; nome: string } | null>(null)
  const [ocultarZerados, setOcultarZerados] = useState(false)
  const [resumo, setResumo] = useState<ResumoEst | null>(null)
  const [itens, setItens] = useState<ItemEst[] | null>(null)
  const [carregandoItens, setCarregandoItens] = useState(false)
  const [erroItens, setErroItens] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')
  const [busca, setBusca] = useState('')

  const consultar = async (l: LojaEst, cob: string) => {
    setErroItens('')
    setCarregandoItens(true)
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
         * PERÍODO E DATA DO CARD — item l.a (05/12/2026)
         * Sem `ano`/`mes` aqui, `sequenciaDoPeriodo` usa o mês CORRENTE e o
         * detalhe escolhe a sequência errada (dez aberto → 2) mesmo quando o
         * card está em nov/26 fechado (que exige 1).
         */
        ano: String(ano),
        mes: String(mes),
        tipo_estoque: tipoEstoque,
        data_ref: String(l.ult_data || l.data || ''),
      })
      const r = (await pb.send(`/backend/v1/casafruti/estoques?${qs.toString()}`, {
        method: 'GET',
      })) as any
      setResumo(r?.resumo || null)
      setItens(r?.itens || [])
    } catch (e: any) {
      setErroItens(e?.message || String(e))
    } finally {
      setCarregandoItens(false)
    }
  }

  const abrirLoja = (l: LojaEst) => {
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
      setErroParam('Datas devem ser no formato DD/MM/AAAA.')
      return
    }
    setErroParam('')
    setFiltroStatus('')
    setBusca('')
    setFiltroGrupo(null)
    setFiltroSubgrupo(null)
    setSel(l)
    void consultar(l, cob)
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

  const nivelInterno = filtroGrupo ? (filtroSubgrupo ? 4 : 3) : 2

  const linhasAgrupadas = useMemo(() => {
    if (!sel) return [] as any[]
    if (nivelInterno === 4) {
      return (visiveis as any[]).filter(
        (it: any) => !filtroSubgrupo || String(it.codgrupo) === String(filtroSubgrupo.cod),
      )
    }
    const porGrupai = nivelInterno === 2
    const acc: Record<string, any> = {}
    for (const it of visiveis) {
      /* nível 3 só do grupo aberto — item i.4b */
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
   * COLUNAS DO NÍVEL 4 — itens i.4e/f (05/12/2026)
   * =============================================
   * O DONO: "as colunas devem ser ordenáveis ao clique simples e poderão ser
   * reorganizadas e redimensionadas por clique e arrasto; todas as
   * personalizações devem ser persistidas por usuário".
   *
   * Uso o `GridConfiguravel`, que JÁ EXISTE no projeto e faz exatamente isso:
   * ordena por clique, arrasta para reordenar, redimensiona pela borda e
   * persiste em `localStorage` na chave `grid:<email>@<id>` — por usuário,
   * como foi exigido. Criar grade nova duplicaria código e perderia essas
   * garantias.
   *
   * O `id` inclui a empresa para a configuração de uma loja não vazar para
   * outra.
   */
  const colunasProduto = useMemo<ColunaGrid<any>[]>(
    () => [
      {
        key: 'codprod',
        titulo: 'Cód',
        largura: 78,
        min: 60,
        fixa: true,
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px] text-gray-600">{i.codprod}</span>
        ),
        valorOrdenacao: (i: any) => Number(i.codprod) || 0,
      },
      {
        key: 'descrprod',
        titulo: 'Produto',
        largura: 300,
        min: 140,
        fixa: true,
        render: (i: any) => (
          <span className="text-[10.5px] text-gray-900" title={i.descrprod}>
            {i.descrprod}
          </span>
        ),
        valorOrdenacao: (i: any) => String(i.descrprod || ''),
      },
      {
        key: 'saldo',
        titulo: 'Saldo',
        largura: 96,
        min: 70,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px] text-gray-700">{num(i.saldo, 2)}</span>
        ),
        valorOrdenacao: (i: any) => Number(i.saldo) || 0,
      },
      {
        key: 'qtd_vendas',
        titulo: 'Vendido',
        largura: 92,
        min: 70,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px] text-gray-500">{num(i.qtd_vendas, 0)}</span>
        ),
        valorOrdenacao: (i: any) => Number(i.qtd_vendas) || 0,
      },
      {
        key: 'custo',
        titulo: 'Custo',
        largura: 100,
        min: 70,
        alinhamento: 'right',
        render: (i: any) => <span className="tabular-nums text-[10.5px]">{brl(i.custo)}</span>,
        valorOrdenacao: (i: any) => Number(i.custo) || 0,
      },
      {
        key: 'preco',
        titulo: 'Preço',
        largura: 100,
        min: 70,
        alinhamento: 'right',
        render: (i: any) => <span className="tabular-nums text-[10.5px]">{brl(i.preco)}</span>,
        valorOrdenacao: (i: any) => Number(i.preco) || 0,
      },
      {
        key: 'perc_cmv',
        titulo: '% CMV',
        largura: 84,
        min: 60,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px]">
            {i.perc_cmv === null || i.perc_cmv === undefined ? '—' : pct(i.perc_cmv)}
          </span>
        ),
        valorOrdenacao: (i: any) => Number(i.perc_cmv) || 0,
      },
      {
        key: 'dias',
        titulo: 'Dias',
        largura: 74,
        min: 50,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px] text-gray-500">{num(i.dias, 0)}</span>
        ),
        valorOrdenacao: (i: any) => Number(i.dias) || 0,
      },
      {
        key: 'status',
        titulo: 'Status',
        largura: 116,
        min: 90,
        render: (i: any) => {
          const cfg = CORES[i.status] || CORES.NORMAL
          return (
            <span
              className="inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold"
              style={{ background: cfg.bg, color: cfg.fg }}
            >
              {cfg.label}
            </span>
          )
        },
        valorOrdenacao: (i: any) => String(i.status || ''),
      },
      {
        key: 'valor_estoque',
        titulo: 'Valor estoque',
        largura: 130,
        min: 90,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-[10.5px] font-semibold text-gray-900">
            {brl(i.valor_estoque)}
          </span>
        ),
        valorOrdenacao: (i: any) => Number(i.valor_estoque) || 0,
      },
    ],
    [],
  )

  /** rodapé por coluna — sobrevive a ocultar/arrastar (item i.4c) */
  const rodapeProduto = useMemo(
    () =>
      ({
        codprod: 'TOTAL',
        descrprod: `${totaisNivel.qtde} produto${totaisNivel.qtde === 1 ? '' : 's'}`,
        saldo: num(totaisNivel.saldo, 2),
        qtd_vendas: '',
        custo: totaisNivel.custoMedio === null ? '—' : brl(totaisNivel.custoMedio),
        preco: '',
        perc_cmv: '',
        dias: '',
        status: '',
        valor_estoque: brl(totaisNivel.valor),
      }) as Record<string, any>,
    [totaisNivel],
  )

  /**
   * COLUNAS DO NÍVEL 1 (LOJAS) — item l.e (08/12/2026)
   * =================================================
   * Ordenáveis por clique (`valorOrdenacao`), redimensionáveis e reorganizáveis
   * por arrasto, e a configuração fica salva por usuário no `GridConfiguravel`
   * (chave `grid:<email>@casafruti-estoque-lojas`).
   * As colunas de variação (%) não são ordenáveis: ordenar por percentual de
   * variação mistura lojas de tamanhos diferentes e não diz nada.
   */
  const colunasLojas: ColunaGrid<any>[] = useMemo(
    () => [
      {
        key: 'codemp',
        titulo: 'Cód',
        largura: 62,
        min: 50,
        alinhamento: 'center',
        render: (l: any) => <span className="tabular-nums text-gray-500">{l.codemp}</span>,
        valorOrdenacao: (l: any) => Number(l.codemp) || 0,
      },
      {
        key: 'empresa',
        titulo: 'Loja',
        largura: 230,
        min: 140,
        fixa: true,
        render: (l: any) => (
          <span className="text-gray-900 font-medium truncate block">{l.empresa}</span>
        ),
        valorOrdenacao: (l: any) => String(l.empresa || ''),
      },
      {
        key: 'ult_data',
        titulo: 'Último inventário',
        largura: 130,
        min: 100,
        alinhamento: 'center',
        render: (l: any) => (
          <span className="inline-flex items-center gap-1 text-gray-600 tabular-nums">
            <CalendarDays className="h-3 w-3 text-gray-400" />
            {dtBr(l.ult_data ?? l.data)}
          </span>
        ),
        valorOrdenacao: (l: any) => String(l.ult_data ?? l.data ?? ''),
      },
      {
        key: 'itens',
        titulo: 'Itens',
        largura: 88,
        min: 60,
        alinhamento: 'right',
        render: (l: any) => <span className="tabular-nums text-gray-700">{num(l.itens, 0)}</span>,
        valorOrdenacao: (l: any) => Number(l.itens) || 0,
      },
      {
        key: 'valor',
        titulo: 'R$ Estoque',
        largura: 118,
        min: 90,
        alinhamento: 'right',
        render: (l: any) => {
          const d = detalhePorEmp[String(l.codemp)]
          if (!d || d.valor === null || d.valor === undefined) return '—'
          return <span className="tabular-nums font-semibold text-gray-900">{brlMil(d.valor)}</span>
        },
        valorOrdenacao: (l: any) => Number(detalhePorEmp[String(l.codemp)]?.valor) || 0,
      },
      {
        key: 'valor_ma',
        titulo: 'R$ Estoque M.A',
        largura: 124,
        min: 95,
        alinhamento: 'right',
        render: (l: any) => (
          <span className="tabular-nums text-gray-700">{brlMil(valoresMA[String(l.codemp)])}</span>
        ),
        valorOrdenacao: (l: any) => Number(valoresMA[String(l.codemp)]) || 0,
      },
      {
        key: 'var_ma',
        titulo: '% Var M.A',
        largura: 96,
        min: 80,
        alinhamento: 'right',
        render: (l: any) => {
          const v = varDe(valoresMA[String(l.codemp)], detalhePorEmp[String(l.codemp)]?.valor)
          if (v === null) return <span style={{ color: '#9ca3af' }}>—</span>
          return (
            <span className="tabular-nums" style={{ color: v >= 0 ? '#b91c1c' : '#047857' }}>
              {v.toFixed(2)}%
            </span>
          )
        },
      },
      {
        key: 'valor_aa',
        titulo: 'R$ Estoque A.A',
        largura: 124,
        min: 95,
        alinhamento: 'right',
        render: (l: any) => (
          <span className="tabular-nums text-gray-700">{brlMil(valoresAA[String(l.codemp)])}</span>
        ),
        valorOrdenacao: (l: any) => Number(valoresAA[String(l.codemp)]) || 0,
      },
      {
        key: 'var_aa',
        titulo: '% Var A.A',
        largura: 96,
        min: 80,
        alinhamento: 'right',
        render: (l: any) => {
          const v = varDe(valoresAA[String(l.codemp)], detalhePorEmp[String(l.codemp)]?.valor)
          if (v === null) return <span style={{ color: '#9ca3af' }}>—</span>
          return (
            <span className="tabular-nums" style={{ color: v >= 0 ? '#b91c1c' : '#047857' }}>
              {v.toFixed(2)}%
            </span>
          )
        },
      },
    ],
    [detalhePorEmp, valoresMA, valoresAA],
  )

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-white" role="dialog" aria-modal="true">
      <div className="w-full h-full flex flex-col bg-white overflow-hidden">
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <Boxes className="h-4 w-4" style={{ color: '#1d4ed8' }} />
                Estoques — Casafruti
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {lojas.length} lojas ·{' '}
                {tipoEstoque === 'atual' ? 'saldo atual' : 'inventário mais recente de cada uma'}
                {adm.length ? ` · ADM's fora: ${adm.join(', ')}` : ''}
              </p>
              {/**
               * CHECKBOX SALDO ATUAL / INVENTÁRIO — RESTAURADO 07/12/2026
               * =========================================================
               * O DONO: "checkbox para alternar entre 'saldo atual' ou 'saldo
               * inventário' sumiu. Restaurar."
               *
               * REGRA DELE: com "saldo atual" DESMARCADO (inventário), usa a
               * última contagem disponível de cada loja até o mês. Com ele
               * MARCADO, usa o saldo vivo de `TGFEST`.
               *
               * O estado `tipoEstoque` já existia e a rota já respeita o
               * parâmetro — o que faltava era o controle na tela.
               */}
              <label className="mt-1.5 inline-flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={tipoEstoque === 'atual'}
                  onChange={(e) => setTipoEstoque(e.target.checked ? 'atual' : 'inventario')}
                  className="h-3 w-3"
                />
                Usar saldo atual (TGFEST) em vez do inventário
              </label>
              {/* M.A/A.A: dizer que estão fora e por quê, em vez de mostrar "—" mudo */}
              {motivoMA && (
                <p className="text-[10px] text-amber-700 mt-0.5" title={motivoMA}>
                  M.A e A.A indisponíveis nesta visão —{' '}
                  <span className="text-amber-600">passar o mouse para o motivo</span>
                </p>
              )}
              {/**
               * AVISO DE ESTOQUE NEGATIVO — 08/12/2026
               * =====================================
               * O dono mandou investigar o saldo negativo. Conclusão: o
               * cálculo está certo, o DADO do ERP está errado.
               *
               * Medido: R$ 5,75 Mi negativos em 11 lojas. Causa provada no
               * produto 12342 (COPO 200ML) — transferência lançada na origem
               * (+9.997 na emp7) e não baixada nos destinos (-9.995 emp8,
               * -7.492 emp10).
               *
               * Regra do dono: não esconder dado real. O valor continua como
               * está, mas o card avisa que parte dele é negativo para ninguém
               * tomar decisão sobre um total que não existe de fato.
               */}
              {valorNegativo !== null && valorNegativo < 0 && (
                <p
                  className="text-[10px] mt-0.5 font-semibold"
                  style={{ color: '#b45309' }}
                  title={
                    'Estoque negativo no ERP: ' +
                    brl(valorNegativo) +
                    ' em ' +
                    qtdNegativa +
                    ' produtos. O valor do card está correto; o dado de origem é que está errado ' +
                    '(transferência lançada na origem e não baixada nos destinos).'
                  }
                >
                  ⚠ {brl(valorNegativo)} em estoque negativo ({qtdNegativa} produtos)
                </p>
              )}
              {/*
               * AVISO DE COMPOSICAO DO SALDO — 07/12/2026
               * ========================================
               * A regra do dono: nao esconder dado real para limpar a tela. O
               * total continua aparecendo inteiro; aqui vai o que explica um
               * numero menor do que o esperado — produto sem custo no cadastro
               * (entra com 0) e quantidade negativa (transferencia nao baixada
               * no destino). Sem isto eu teria trocado um silencio por outro.
               */}
              {(semCusto > 0 || linhasNeg > 0) && (
                <p className="text-[10px] text-gray-600 mt-0.5">
                  {semCusto > 0 && (
                    <span className="mr-2">
                      {semCusto} produto(s) sem custo no cadastro (valor 0)
                    </span>
                  )}
                  {linhasNeg > 0 && (
                    <span>
                      {linhasNeg} linha(s) com quantidade negativa ({brl(valorNeg)})
                    </span>
                  )}
                </p>
              )}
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
          {/**
           * NÍVEL 1 EM GridConfiguravel — item l.e (08/12/2026)
           * ==================================================
           * O DONO: "as colunas da tabela/grade nos níveis 1 e 2 devem ser
           * ordenáveis ao clique simples, reorganizadas e redimensionadas por
           * arrasto, e memorizadas por usuário".
           *
           * Era um `<table>` fixo: cabeçalho sem clique, largura em `%` e
           * nenhuma persistência. O `GridConfiguravel` — que o nível 4 já usa —
           * faz as três coisas: ordena por `valorOrdenacao`, redimensiona e
           * reorganiza por arrasto, e salva a configuração por usuário
           * (chave `grid:<email>@casafruti-estoque-lojas`).
           */}
          {!sel && (
            <GridConfiguravel
              generico={null as unknown as any}
              id="casafruti-estoque-lojas"
              colunas={colunasLojas}
              linhas={lojas as any[]}
              chaveLinha={(l: any) => String(l.codemp)}
              vazio="Nenhuma loja com estoque no período."
              onRowClick={(l: any) => abrirLoja(l)}
              rodapePorColuna={{
                codemp: () => 'TOTAL',
                empresa: () => `${lojas.length} lojas`,
                ult_data: () => '',
                itens: () =>
                  num(
                    lojas.reduce((a, l) => a + (Number(l.itens) || 0), 0),
                    0,
                  ),
                valor: () => brlMil(estoqueAtual),
                valor_ma: () => brlMil(estoqueMA),
                var_ma: () => '',
                valor_aa: () => brlMil(estoqueAA),
                var_aa: () => '',
              }}
            />
          )}

          {false && (
            <table className="w-full text-[11.5px]" style={{ tableLayout: 'fixed' }}>
              <thead className="sticky top-0 bg-gray-50 z-10">
                <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <th
                    className="text-left px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '6%' }}
                  >
                    Cód
                  </th>
                  <th
                    className="text-left px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '36%' }}
                  >
                    Loja
                  </th>
                  <th
                    className="text-center px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '12%' }}
                  >
                    Último inventário
                  </th>
                  <th
                    className="text-right px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '9%' }}
                  >
                    Itens
                  </th>
                  <th
                    className="text-right px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '12%' }}
                  >
                    R$ Estoque
                    <div className="text-[9px] font-normal text-gray-400 leading-none mt-0.5">
                      {tipoEstoque === 'atual' ? 'saldo atual' : 'últ. inventário'}
                    </div>
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '11%' }}
                  >
                    R$ Estoque M.A
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '8%' }}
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
                    style={{ width: '8%' }}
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
                        {dtBr(l.ult_data ?? l.data)}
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
                     * M.A E A.A POR LOJA — 07/12/2026
                     * ===============================
                     * Estavam cravados como "—" no código, herança de quando os
                     * períodos comparativos não existiam. A rota agora manda
                     * `valor_ma` e `valor_aa` por loja; aqui só formata.
                     */}
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                      {brlMil(valoresMA[String(l.codemp)])}
                    </td>
                    <td
                      className="px-2 py-1.5 text-right tabular-nums"
                      style={{
                        color:
                          varDe(
                            valoresMA[String(l.codemp)],
                            detalhePorEmp[String(l.codemp)]?.valor,
                          ) === null
                            ? '#9ca3af'
                            : (varDe(
                                  valoresMA[String(l.codemp)],
                                  detalhePorEmp[String(l.codemp)]?.valor,
                                ) as number) >= 0
                              ? '#b91c1c'
                              : '#047857',
                      }}
                    >
                      {(() => {
                        const v = varDe(
                          valoresMA[String(l.codemp)],
                          detalhePorEmp[String(l.codemp)]?.valor,
                        )
                        return v === null ? '—' : `${v.toFixed(2)}%`
                      })()}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                      {brlMil(valoresAA[String(l.codemp)])}
                    </td>
                    <td
                      className="px-2 py-1.5 text-right tabular-nums"
                      style={{
                        color:
                          varDe(
                            valoresAA[String(l.codemp)],
                            detalhePorEmp[String(l.codemp)]?.valor,
                          ) === null
                            ? '#9ca3af'
                            : (varDe(
                                  valoresAA[String(l.codemp)],
                                  detalhePorEmp[String(l.codemp)]?.valor,
                                ) as number) >= 0
                              ? '#b91c1c'
                              : '#047857',
                      }}
                    >
                      {(() => {
                        const v = varDe(
                          valoresAA[String(l.codemp)],
                          detalhePorEmp[String(l.codemp)]?.valor,
                        )
                        return v === null ? '—' : `${v.toFixed(2)}%`
                      })()}
                    </td>{' '}
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-white shadow-[0_-1px_0_#e5e7eb]">
                <tr>
                  <td className="px-3 py-2 font-bold text-gray-700">TOTAL</td>
                  <td className="px-2 py-2 font-bold text-gray-700">{lojas.length} lojas</td>
                  <td className="px-2 py-2 text-center text-gray-400">—</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">
                    {num(
                      lojas.reduce((a, l) => a + (Number(l.itens) || 0), 0),
                      0,
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">
                    {brlMil(estoqueAtual)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                    {brlMil(estoqueMA)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-gray-400">—</td>
                  <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                    {brlMil(estoqueAA)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-gray-400">—</td>
                </tr>
              </tfoot>
            </table>
          )}

          {sel && (
            <>
              <div className="flex items-center gap-2 flex-wrap text-[11px] mb-2 px-4 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSel(null)
                    setFiltroGrupo(null)
                    setFiltroSubgrupo(null)
                  }}
                  className="text-gray-600 hover:underline"
                >
                  ← Voltar às lojas
                </button>
                <span className="text-gray-300">›</span>
                <span className="font-semibold text-gray-900">{sel.empresa}</span>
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

              {carregandoItens && (
                <div className="px-4 py-2">
                  <NuvemCarregando
                    ativo={carregandoItens}
                    alturaMin={200}
                    /**
                     * ROTA LEVE DA NUVEM NO NÍVEL 2 — item l.c (08/12/2026)
                     * =================================================
                     * "Exibir imediatamente nuvem de grupos ao clicar numa loja
                     * do nível 1 para abrir o nível 2."
                     *
                     * A nuvem usava a MESMA rota do detalhe (20-40 s, porque
                     * cruza vendas, compras, preço e custo). Agora usa
                     * `?nuvem=1`, que lê duas tabelas locais e devolve nome +
                     * valor por grupo — medido em 0,6 s. A nuvem nasce
                     * enquanto a grade continua carregando.
                     */
                    urlLeve={
                      nivelInterno === 2
                        ? `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1`
                        : undefined
                    }
                    fonte={{
                      url: `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1`,
                      campo: 'palavra',
                      campoValor: 'valor',
                      rotulo: 'Grupos de produtos',
                    }}
                    palavrasValoradas={
                      nivelInterno === 2 && !filtroGrupo
                        ? (linhasAgrupadas as any[]).map((g) => ({
                            texto: String(g.nome || ''),
                            valor: Number(g.valor_estoque) || 0,
                          }))
                        : nivelInterno === 3
                          ? (linhasAgrupadas as any[]).map((g) => ({
                              texto: String(g.nome || ''),
                              valor: Number(g.valor_estoque) || 0,
                            }))
                          : lojas.map((l) => ({
                              texto: String(l.empresa || ''),
                              valor: Number(
                                detalhePorEmp[String(l.codemp)]?.valor ??
                                  valoresAA[String(l.codemp)] ??
                                  0,
                              ),
                            }))
                    }
                  />
                  <div className="flex flex-col items-center gap-2 py-4 text-[12px] text-gray-500">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Calculando estoque, preço e giro…
                  </div>
                </div>
              )}

              {erroItens && (
                <div className="mx-4 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroItens}
                </div>
              )}

              {/* NÍVEIS 2 e 3 — tabela simples (agregação por grupo/subgrupo) */}
              {!carregandoItens && itens && nivelInterno !== 4 && (
                <div className="overflow-auto">
                  <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                    <thead className="sticky top-0 bg-gray-50 z-10">
                      <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '5%' }}
                        >
                          Cód
                        </th>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '27%' }}
                        >
                          {nivelInterno === 3 ? 'Subgrupo' : 'Grupo'}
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
                          style={{ width: '6%' }}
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
                      {/* a tabela inteira já está sob nivelInterno !== 4 */}
                      {(linhasAgrupadas as any[]).map((g) => (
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

                      {/* o nível 4 usa a grade configurável, fora desta tabela */}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-white shadow-[0_-1px_0_#e5e7eb]">
                      <tr>
                        <td className="px-2 py-1.5 font-bold text-gray-700">TOTAL</td>
                        <td className="px-2 py-1.5 font-bold text-gray-700">
                          {/* esta tabela só existe nos níveis 2 e 3 */}
                          {totaisNivel.qtde}{' '}
                          {nivelInterno === 3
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
                </div>
              )}

              {/* NÍVEL 4 — grade configurável: ordena, arrasta, redimensiona e persiste por usuário */}
              {!carregandoItens && itens && nivelInterno === 4 && (
                <div className="flex-1 overflow-hidden">
                  <GridConfiguravel
                    id={'casafruti-estoque-prod-' + String(sel?.codemp || 'x')}
                    colunas={colunasProduto}
                    linhas={linhasAgrupadas as any[]}
                    chaveLinha={(i: any) => String(i.codprod)}
                    rodapePorColuna={rodapeProduto}
                    generico={null as any}
                    vazio="Nenhum produto neste subgrupo."
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div
          className="px-4 py-1.5 border-t text-[10px] text-gray-500 shrink-0 bg-white flex items-center justify-between gap-3"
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

/**
 * CARD DE ESTOQUES — a visão compacta da grade de 12 cards
 * =======================================================
 * É ESTE componente que a grade usa. Mostra o valor de estoque e as variações
 * M.A/A.A e abre o detalhe ao clique — padrão dos outros cards.
 *
 * A tela cheia (`DetalheEstoque`) só aparece DEPOIS do clique.
 */
export function CardEstoqueCasafruti({ ano, mes }: { ano: number; mes: number }) {
  const [aberto, setAberto] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [valor, setValor] = useState<number | null>(null)
  const [valorMA, setValorMA] = useState<number | null>(null)
  const [valorAA, setValorAA] = useState<number | null>(null)
  const [varMA, setVarMA] = useState<number | null>(null)
  const [varAA, setVarAA] = useState<number | null>(null)
  const [nLojas, setNLojas] = useState(0)
  /**
   * SALDO ATUAL NO PRÓPRIO CARD — item l.a (07/12/2026)
   * ==================================================
   * O dono pediu os dois valores lado a lado: inventário à esquerda (como
   * já era) e saldo atual à direita. São DUAS fontes distintas
   * (`casafruti_estoque_resumo` e `casafruti_estoque_atual`), então cada uma
   * tem sua leitura.
   */
  const [saldoAtual, setSaldoAtual] = useState<number | null>(null)
  /** tamanho do estoque negativo no ERP — sinalizado no cabeçalho */
  const [valorNegativo, setValorNegativo] = useState<number | null>(null)
  const [qtdNegativa, setQtdNegativa] = useState(0)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await pb.send(
          `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=inventario`,
          { method: 'GET' },
        )) as any
        if (!vivo) return
        setValor(typeof r?.valor_estoque === 'number' ? r.valor_estoque : null)
        setValorMA(typeof r?.valor_estoque_ma === 'number' ? r.valor_estoque_ma : null)
        setValorAA(typeof r?.valor_estoque_aa === 'number' ? r.valor_estoque_aa : null)
        setVarMA(typeof r?.var_estoque_ma === 'number' ? r.var_estoque_ma : null)
        setVarAA(typeof r?.var_estoque_aa === 'number' ? r.var_estoque_aa : null)
        setNLojas((r?.empresas || []).length)
        /* segunda leitura: saldo vivo do TGFEST */
        try {
          const r2 = (await pb.send(
            `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=atual`,
            { method: 'GET' },
          )) as any
          if (vivo) {
            setSaldoAtual(typeof r2?.valor_estoque === 'number' ? r2.valor_estoque : null)
            setValorNegativo(typeof r2?.valor_negativo === 'number' ? r2.valor_negativo : null)
            setQtdNegativa(Number(r2?.qtd_negativa) || 0)
          }
        } catch (_) {
          if (vivo) setSaldoAtual(null)
        }
      } catch (e: any) {
        if (vivo) setErro(e?.message || String(e))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const COR = '#1d4ed8'

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        disabled={carregando}
        className="w-full text-left bg-white rounded-xl border p-2.5 h-full min-h-[104px] flex flex-col hover:shadow-md transition-shadow disabled:opacity-60"
        style={{ borderColor: '#e5e7eb' }}
      >
        <div className="flex items-start gap-1.5 min-w-0">
          <span
            className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
            style={{ background: COR + '18', color: COR }}
          >
            <Boxes className="h-3 w-3" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-gray-900 leading-tight">Estoques</div>
            <div className="text-[8.5px] text-gray-500 leading-tight">
              TGFCTE · último inventário · {nLojas} lojas
            </div>
          </div>
        </div>

        {carregando ? (
          <div className="flex-1 flex items-center mt-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
          </div>
        ) : erro ? (
          <div className="flex-1 flex items-center mt-1">
            <div className="text-[9px] text-red-600 leading-tight">{erro.slice(0, 60)}</div>
          </div>
        ) : (
          /**
           * INVENTÁRIO À ESQUERDA, SALDO ATUAL À DIREITA — item l.a
           * ======================================================
           * "Exibir à esquerda do card valor do estoque conforme último
           * inventário (manter exibição atual) e à direita valor conforme
           * saldo atual."
           *
           * Antes era UM valor só, que trocava de fonte conforme o checkbox.
           * Agora os dois aparecem juntos: a diferença entre o inventário e o
           * saldo vivo fica visível sem precisar alternar.
           */
          <div className="flex-1 flex items-end justify-between gap-1 mt-1">
            <div className="min-w-0">
              <div className="text-[6.5px] text-gray-400 uppercase tracking-wide font-semibold leading-none">
                inventário
              </div>
              <div
                className="text-[12px] font-bold tabular-nums leading-tight truncate"
                style={{ color: COR }}
              >
                {brlMil(valor)}
              </div>
            </div>
            <div className="w-px self-stretch" style={{ background: '#E5E7EB' }} />
            <div className="min-w-0 text-right">
              <div className="text-[6.5px] text-gray-400 uppercase tracking-wide font-semibold leading-none">
                saldo atual
              </div>
              <div
                className="text-[12px] font-bold tabular-nums leading-tight truncate"
                style={{ color: '#B45309' }}
              >
                {brlMil(saldoAtual)}
              </div>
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
              {valorMA === null ? '—' : brlMil(valorMA)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (varMA ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {varMA === null ? '—' : pct(varMA)}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              A.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {valorAA === null ? '—' : brlMil(valorAA)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (varAA ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {varAA === null ? '—' : pct(varAA)}
            </div>
          </div>
        </div>
      </button>

      {aberto && <DetalheEstoque ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

export default CardEstoqueCasafruti
