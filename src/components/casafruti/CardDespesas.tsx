import { useEffect, useMemo, useState } from 'react'
import { Loader2, AlertTriangle, Wallet, X, ArrowLeft, Maximize2, Minimize2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { DrilldownModal, type TrilhaItem } from '@/components/common/DrilldownModal'
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { FiltroPeriodoRange, type RangeDatas } from '@/components/common/FiltroPeriodoRange'
import { cn } from '@/lib/utils'
import { useRotuloCard } from '@/components/casafruti/useRotuloCard'

/**
 * CARD DESPESAS — 4 NÍVEIS (29/11/2026)
 * =====================================
 *
 * PEDIDO DO DONO (item 12)
 *   Card "Despesas" à direita do "Consumo", com R$ e % do M.A abaixo à
 *   esquerda e do A.A abaixo à direita. Ao clicar, 4 níveis:
 *     1 loja → 2 grupo de naturezas → 3 natureza → 4 documentos (TGFFIN)
 *
 * FONTES NO ERP CASAFRUTI
 *   · Despesa: TGFFIN.VLRDESDOB por CODNAT, em DTNEG
 *   · Orçado:  TGFMET.PREVDESP por CODNAT + CODEMP + DTREF
 *   · Árvore:  TGFNAT.CODNATPAI (graus 1..4)
 *   · Receita Líquida = RECEITA BRUTA (1010000) − DEDUÇÕES DE VENDA (1020000)
 *
 * ORÇAMENTO VAZIO HOJE: TGFMET não tem uma linha no ERP. As colunas
 * R$ Orçado / % Var Orçado existem e aparecem como "—"; quando o orçamento
 * for cadastrado o card passa a exibi-lo sem mudança de código.
 *
 * O QUE CONTA COMO DESPESA (medido em 29/11/2026 em TGFFIN nov/26):
 *   INVESTIMENTO EM ESTOQUE  18.355.249,32  ← compra de mercadoria (não)
 *   RECEITA BRUTA            17.226.147,41  ← entrada (não)
 *   DESPESAS OPERACIONAIS     3.337.102,16  ← despesa (sim)
 *   DESPESAS COM PESSOAL      1.772.910,96  ← despesa (sim)
 *   DEDUCOES DE VENDA (-)     1.080.240,39  ← compõe receita líquida (não)
 * O backend aplica esse filtro: despesa do mês = R$ 5,1 Mi e 27,9% da RL.
 */

interface LinhaDespesa {
  codemp?: number
  loja?: string
  codgruponat?: number
  grupo?: string
  codnat?: number
  natureza?: string
  orcado: number | null
  mes: number | null
  var_orcado: number | null
  ma: number | null
  var_ma: number | null
  aa: number | null
  var_aa: number | null
  receita_liquida?: number | null
  perc_receita: number | null
}

interface DocDespesa {
  data: string
  codparc: number | null
  parcc: string
  numnota: number | null
  valor: number | null
  natureza: string
}

interface CardDesp {
  mes: number
  ma: number
  aa: number
  var_ma: number | null
  var_aa: number | null
  receita_liquida: number
  perc_receita: number | null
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

const cacheDesp = new Map<string, Promise<any>>()

/**
 * BUSCA COM TIMEOUT LONGO — 29/11/2026
 *
 * O card de Despesas levou "Something went wrong" na tela enquanto a rota
 * respondia 200 em 21 s por HTTP direto. Motivo: o card monta junto com os
 * outros 8 e, com o `AbortController` padrão, a conexão caía antes.
 *
 * A consulta de despesas lê TGFFIN + TGFNAT + TGFMET e o custo é o volume:
 * 287 mil lançamentos no mês. Aqui dou 150 s, como as outras rotas pesadas
 * do projeto, e mostro aviso a partir de 8 s.
 */
function buscarDesp(url: string): Promise<any> {
  const g = cacheDesp.get(url)
  if (g) return g
  /**
   * `pb.send` NÃO aceita timeout longo como o `fetch` — o SDK embrulha a
   * requisição e devolve "Something went wrong" quando passa do limite dele,
   * mesmo com o backend respondendo 200.
   *
   * MEDIDO (log de produção 29/11/2026 17:22:53):
   *   GET despesas=card  →  status 200, execTime 20.277 ms
   *   e a tela ainda mostrava erro → o cliente desistiu, não o servidor.
   *
   * Aqui uso `fetch` direto com o token do PocketBase: controle total do
   * tempo e da mensagem de erro.
   */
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
      cacheDesp.delete(url)
      throw e
    })
  cacheDesp.set(url, p)
  return p
}

const BASE = '/backend/v1/casafruti/grupos-arvore'

// ============================================================================
// COLUNAS DOS NÍVEIS 1..3 — as 9 pedidas pelo dono, na mesma ordem
// ============================================================================
function colunasNivel(
  primeiraTitulo: string,
  primeiraValor: (l: LinhaDespesa) => string,
): ColunaGrid<LinhaDespesa>[] {
  return [
    {
      key: 'nome',
      titulo: primeiraTitulo,
      largura: 210,
      fixa: true,
      render: (l) => <span className="text-[10.5px]">{primeiraValor(l)}</span>,
      valorOrdenacao: (l) => primeiraValor(l),
    },
    {
      key: 'orcado',
      titulo: 'R$ Orçado',
      largura: 118,
      alinhamento: 'right',
      render: (l) => (
        <span className="tabular-nums text-[10.5px]">{l.orcado ? brl(l.orcado) : '—'}</span>
      ),
      valorOrdenacao: (l) => l.orcado || 0,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 118,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{brl(l.mes)}</span>,
      valorOrdenacao: (l) => l.mes || 0,
    },
    {
      key: 'var_orcado',
      titulo: '% Var Orçado',
      largura: 108,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{pctTxt(l.var_orcado)}</span>,
      valorOrdenacao: (l) => l.var_orcado || 0,
    },
    {
      key: 'ma',
      titulo: 'R$ M.A',
      largura: 112,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{brl(l.ma)}</span>,
      valorOrdenacao: (l) => l.ma || 0,
    },
    {
      key: 'var_ma',
      titulo: '% Var M.A',
      largura: 100,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{pctTxt(l.var_ma)}</span>,
      valorOrdenacao: (l) => l.var_ma || 0,
    },
    {
      key: 'aa',
      titulo: 'R$ A.A',
      largura: 112,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{brl(l.aa)}</span>,
      valorOrdenacao: (l) => l.aa || 0,
    },
    {
      key: 'var_aa',
      titulo: '% Var A.A',
      largura: 100,
      alinhamento: 'right',
      render: (l) => <span className="tabular-nums text-[10.5px]">{pctTxt(l.var_aa)}</span>,
      valorOrdenacao: (l) => l.var_aa || 0,
    },
    {
      key: 'perc_receita',
      titulo: '% Receita Líquida',
      largura: 128,
      alinhamento: 'right',
      render: (l) => (
        <span className="tabular-nums text-[10.5px]">
          {l.perc_receita === null || l.perc_receita === undefined
            ? '—'
            : `${l.perc_receita.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`}
        </span>
      ),
      valorOrdenacao: (l) => l.perc_receita || 0,
    },
  ]
}

const COLUNAS_DOC: ColunaGrid<DocDespesa>[] = [
  {
    key: 'data',
    titulo: 'Data do documento',
    largura: 118,
    render: (d) => <span className="tabular-nums text-[10.5px]">{d.data}</span>,
    valorOrdenacao: (d) => d.data,
  },
  {
    key: 'codparc',
    titulo: 'Cód parceiro',
    largura: 100,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-[10.5px]">{d.codparc ?? '—'}</span>,
    valorOrdenacao: (d) => d.codparc || 0,
  },
  {
    key: 'parcc',
    titulo: 'Nome do parceiro',
    largura: 230,
    render: (d) => <span className="text-[10.5px]">{d.parcc}</span>,
    valorOrdenacao: (d) => d.parcc,
  },
  {
    key: 'natureza',
    titulo: 'Descrição da Natureza',
    largura: 200,
    render: (d) => <span className="text-[10.5px] text-gray-600">{d.natureza}</span>,
    valorOrdenacao: (d) => d.natureza,
  },
  {
    key: 'numnota',
    titulo: 'Nº NF/Documento',
    largura: 130,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-[10.5px]">{d.numnota ?? '—'}</span>,
    valorOrdenacao: (d) => d.numnota || 0,
  },
  {
    key: 'valor',
    titulo: 'R$ da NF/Documento',
    largura: 140,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums font-semibold text-[10.5px]">{brl(d.valor)}</span>,
    valorOrdenacao: (d) => d.valor || 0,
  },
]

// ============================================================================
// CARD
// ============================================================================
/**
 * MEMORIA DO ULTIMO FILTRO — 20/12/2026 (Rodada 3, item a)
 * Ver a explicacao completa no CardFluxoCaixa: preferencia de TELA do usuario,
 * guardada em localStorage, chave por card para nao haver interferencia.
 */
function lerFiltroSalvo(id: string): number | null {
  try {
    const s = window.localStorage.getItem('casafruti_filtro_v1:' + id)
    if (!s) return null
    const n = Number(s)
    return isFinite(n) && n > 0 ? n : null
  } catch (_) {
    return null
  }
}
function salvarFiltro(id: string, emp: number | null) {
  try {
    if (emp) window.localStorage.setItem('casafruti_filtro_v1:' + id, String(emp))
    else window.localStorage.removeItem('casafruti_filtro_v1:' + id)
  } catch (_) {
    /* localStorage bloqueado (modo privado/cota): o filtro simplesmente nao
       e memorizado. NAO pode derrubar a tela por causa de uma preferencia. */
  }
}

export function CardDespesas({ ano, mes }: { ano: number; mes: number }) {
  /* ITEM 4 — 18/12/2026: titulo vindo do editor de colunas */
  const nome = useRotuloCard('casafruti-todos-cards')
  const [card, setCard] = useState<CardDesp | null>(null)
  const [orc, setOrc] = useState<boolean | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarDesp(`${BASE}?despesas=card&ano=${ano}&mes=${mes}`)
      .then((d: any) => {
        if (!vivo) return
        setCard(d?.card || null)
        setOrc(!!d?.orcamento_disponivel)
      })
      .catch((e: any) => {
        if (!vivo) return
        // mensagem ÚTIL em vez de "Something went wrong": as duas causas reais
        // são timeout (a consulta é pesada) ou instabilidade do backend.
        const m = String(e?.message || e)
        setErro(
          /abort|timeout|signal/i.test(m)
            ? 'Consulta demorou mais que 150 s. Tente novamente.'
            : 'Falha ao carregar: ' + m.slice(0, 50),
        )
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const cor = '#0f766e'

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
            style={{ background: cor + '18', color: cor }}
          >
            <Wallet className="h-3 w-3" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-gray-900 leading-tight">
              {nome('despesas', 'Despesas')}
            </div>
            <div className="text-[8.5px] text-gray-500 leading-tight">
              TGFFIN · por natureza{orc === false ? ' · sem orçamento' : ''}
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
          <div className="flex-1 flex items-center mt-1">
            <div
              className="text-[13px] font-bold tabular-nums leading-tight"
              style={{ color: cor }}
            >
              {brlMil(card?.mes)}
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
              {brlMil(card?.ma)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (card?.var_ma ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {pctTxt(card?.var_ma)}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              A.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {brlMil(card?.aa)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (card?.var_aa ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {pctTxt(card?.var_aa)}
            </div>
          </div>
        </div>
      </button>

      {aberto && <DetalheDespesas ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

// ============================================================================
// DETALHE — 4 NÍVEIS
// ============================================================================
/**
 * GRUPO CASAFRUTI — 20/12/2026
 * ============================
 * Lista de empresas do grupo para o dropdown. A lista do N1 do Despesas só
 * traz empresa COM LANÇAMENTO no mês — a 15 (TIJUCA) não tem despesa em
 * dez/2026 e por isso desaparecia, contrariando o pedido do dono:
 *   "Empresas 2, 5 e 15 entram no card despesas e fluxo de caixas e nos
 *    totais (...) e também no dropdown".
 * Aqui as duas fontes se somam: o que tem movimento entra com o nome REAL do
 * ERP; o que não tem entra com "Empresa N" e valor zero.
 */
const EMPRESAS_CASAFRUTI = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

function DetalheDespesas({
  ano,
  mes,
  onFechar,
}: {
  ano: number
  mes: number
  onFechar: () => void
}) {
  const [nivel, setNivel] = useState<1 | 2 | 3 | 4>(1)
  /**
   * ULTIMO FILTRO MEMORIZADO — 20/12/2026 (Rodada 3, item a).
   * Ver o comentario de `lerFiltroSalvo` no CardFluxoCaixa: mesma regra,
   * chave propria (`despesas`), para as duas telas nao se influenciarem.
   */
  const [emp, setEmp] = useState<number | null>(() => lerFiltroSalvo('despesas'))
  const [empNome, setEmpNome] = useState('')
  const [colunasAberto, setColunasAberto] = useState(false)
  /** faixa de datas — ver bloco depois de `docs` (TDZ) */

  useEffect(() => {
    salvarFiltro('despesas', emp)
  }, [emp])
  const [grupo, setGrupo] = useState<number | null>(null)
  const [grupoNome, setGrupoNome] = useState('')
  const [nat, setNat] = useState<number | null>(null)
  const [natNome, setNatNome] = useState('')

  const [linhas, setLinhas] = useState<LinhaDespesa[]>([])
  const [docs, setDocs] = useState<DocDespesa[]>([])
  /**
   * FAIXA DE DATAS — 20/12/2026 (decisão 1 do dono).
   * ================================================
   * "faça o calendário com range de datas somente nos cards 'despesas' e
   * 'fluxo de caixa'".
   *
   * ONDE VALE: no NÍVEL 4 (documentos), o único com data por linha. Os níveis
   * 1 a 3 são AGREGADOS do mês inteiro: filtrar por faixa ali mudaria o total
   * do grupo, que é o número que a tela promete.
   *
   * TDZ: este bloco PRECISA vir depois de `docs`. Na primeira tentativa ele
   * ficou antes do useState e o build passou, mas na tela daria
   * "Cannot access 'docs' before initialization".
   */
  /**
   * RECORTE DO NIVEL ANTERIOR — 20/12/2026.
   * Serve a nuvem do N4, que abre sem linha nenhuma durante a espera: em vez
   * de area em branco, ela desenha as naturezas/lojas que o usuario acabou de
   * ver. Preferencia de leitura, nao dado novo.
   */
  const [linhasAnteriores, setLinhasAnteriores] = useState<any[]>([])
  useEffect(() => {
    if (!linhas.length) return
    const t = setTimeout(() => setLinhasAnteriores(linhas), 0)
    return () => clearTimeout(t)
  }, [linhas])

  const [range, setRange] = useState<RangeDatas | null>(null)

  /**
   * FILTRO DO NÍVEL 4 — CORRIGIDO 21/12/2026 (TAREFA OPEX b).
   * =======================================================
   * O DONO: "ao clicar em uma natureza no N3, o nível 4 (documentos) não
   * exibe os documentos da natureza clicada" — e o print mostra
   * "Nenhum documento no período." com "TOTAL (0 documentos)" ao lado de
   * R$ 4.055,17.
   *
   * CAUSA RAIZ (medida na rota): a API devolve `data` como **DD/MM/AAAA**
   * (`14/12/2026`), mas `range.de`/`range.ate` são **ISO** (`2026-12-04`).
   * A comparação era de TEXTO:
   *
   *     '14/12/2026' >= '2026-12-04'   ->  false
   *
   * porque o primeiro caractere é `1` (0x31) e o outro é `2` (0x32). Ou
   * seja: **TODO documento era descartado**, sempre, em qualquer período.
   * Não era "não tem documento": era o filtro comparando formatos
   * diferentes. Exatamente a mesma família de defeito da data com `T` ×
   * espaço que já corrigi no vigia de e-mail.
   *
   * CORREÇÃO: normalizar para ISO antes de comparar, aceitando os dois
   * formatos (DD/MM/AAAA e AAAA-MM-DD).
   */
  const paraIso = (v: any): string => {
    const s = String(v || '').trim()
    if (!s) return ''
    if (s.indexOf('-') > 0) return s.slice(0, 10)
    const p = s.split('/')
    if (p.length === 3) return p[2] + '-' + p[1] + '-' + p[0]
    return s
  }

  const docsVisiveis = range
    ? docs.filter((d) => {
        const k = paraIso(d.data)
        if (!k) return false
        return k >= range.de && k <= range.ate
      })
    : docs
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [maximizado, setMaximizado] = useState(false)
  const [orcamento, setOrcamento] = useState<boolean | null>(null)
  /**
   * LOJAS DO FILTRO — 20/12/2026
   * ============================
   * O DONO pediu o filtro de loja com dropdown também no Despesas, incluindo
   * as empresas 2 (ADM RJ), 5 (ADM ES) e 15 (TIJUCA). A lista vem do próprio
   * N1 — que nesta rodada deixou de esconder as ADM. Sem lista fixa: loja nova
   * no ERP aparece sozinha.
   */
  const [lojas, setLojas] = useState<{ codemp: number; nome: string }[]>([])
  const [abreLoja, setAbreLoja] = useState(false)

  useEffect(() => {
    let vivo = true
    buscarDesp(`${BASE}?despesas=n1&ano=${ano}&mes=${mes}&todasemp=1`)
      .then((d: any) => {
        if (!vivo) return
        const arr = (d?.n1 || []) as any[]
        const vistas: { codemp: number; nome: string }[] = arr
          .map((x: any) => ({ codemp: Number(x.codemp), nome: String(x.loja || '') }))
          .filter((x: { codemp: number }) => x.codemp > 0)
        const tem = new Set(vistas.map((x) => x.codemp))
        for (const ce of EMPRESAS_CASAFRUTI) {
          if (!tem.has(ce)) vistas.push({ codemp: ce, nome: 'Empresa ' + ce })
        }
        vistas.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
        setLojas(vistas)
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const url = useMemo(() => {
    if (nivel === 1) return `${BASE}?despesas=n1&ano=${ano}&mes=${mes}`
    if (nivel === 2) return `${BASE}?despesas=n2&ano=${ano}&mes=${mes}&empresa=${emp}`
    if (nivel === 3)
      return `${BASE}?despesas=n3&ano=${ano}&mes=${mes}&empresa=${emp}&grupo=${grupo}`
    return `${BASE}?despesas=n4&ano=${ano}&mes=${mes}&empresa=${emp}&nat=${nat}`
  }, [nivel, ano, mes, emp, grupo, nat])

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarDesp(url)
      .then((d: any) => {
        if (!vivo) return
        setOrcamento(!!d?.orcamento_disponivel)
        if (nivel === 4) {
          setDocs(d?.n4 || [])
          setLinhas([])
        } else {
          setLinhas(d?.[`n${nivel}`] || [])
          setDocs([])
        }
      })
      .catch((e: any) => {
        if (vivo) setErro(e?.message || String(e))
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [url, nivel])

  const total = linhas.reduce((s, l) => s + (l.mes || 0), 0)
  const totalOrc = linhas.reduce((s, l) => s + (l.orcado || 0), 0)
  const totalMa = linhas.reduce((s, l) => s + (l.ma || 0), 0)
  const totalAa = linhas.reduce((s, l) => s + (l.aa || 0), 0)
  const totalRL = linhas.reduce((s, l) => s + (l.receita_liquida || 0), 0)
  /**
   * TOTAL DE DOCUMENTOS — soma o que está NA GRADE, não tudo.
   * =========================================================
   * Era `docs.reduce(...)`: somava TODOS os documentos da natureza, mesmo
   * os filtrados fora pelo período. Era por isso que o rodapé mostrava
   * R$ 4.055,17 ao lado de "TOTAL (0 documentos)" — o número e a contagem
   * vinham de universos diferentes. Agora os dois saem de `docsVisiveis`.
   */
  const totalDocs = docsVisiveis.reduce((s, d) => s + (d.valor || 0), 0)

  const colunas = useMemo(() => {
    if (nivel === 1) {
      /**
       * ITEM 12c (29/11/2026): "o agrupamento por loja/empresa no nível 1 não
       * está exibindo colunas: Cód loja, Nome da loja".
       *
       * Antes havia UMA coluna "Loja / Empresa". Agora são duas, como o dono
       * pediu — o código separado do nome, cada uma ordenável.
       */
      const base = colunasNivel('Nome da loja', (l) => String(l.loja || ''))
      return [
        {
          key: 'codemp',
          titulo: 'Cód loja',
          largura: 90,
          min: 70,
          fixa: true,
          render: (l) => (
            <span className="tabular-nums text-[10.5px] text-gray-600">{l.codemp ?? '—'}</span>
          ),
          valorOrdenacao: (l) => l.codemp || 0,
        },
        ...base,
      ]
    }
    if (nivel === 2) return colunasNivel('Grupo de Naturezas', (l) => String(l.grupo || ''))
    return colunasNivel('Descrição da Natureza', (l) => String(l.natureza || ''))
  }, [nivel])

  const tituloNivel =
    nivel === 1
      ? 'Nível 1 · Loja / Empresa'
      : nivel === 2
        ? `Nível 2 · Grupo de Naturezas · ${empNome}`
        : nivel === 3
          ? `Nível 3 · Natureza · ${empNome} › ${grupoNome}`
          : `Nível 4 · Documentos · ${empNome} › ${grupoNome} › ${natNome}`

  const voltar = () => {
    if (nivel === 4) setNivel(3)
    else if (nivel === 3) setNivel(2)
    else if (nivel === 2) setNivel(1)
  }

  /**
   * DRILLDOWN PADRÃO — item 0 do dono (01/12/2026)
   * ===============================================
   * Substitui o wrapper próprio deste card pelo `DrilldownModal` comum, que
   * já garante:
   *   a) a tela anterior NÃO fica visível (fundo branco opaco)
   *   b) abre em TELA CHEIA
   *   c) trilha clicável + botão Voltar + Esc
   *   d) barra de progresso com % DENTRO da barra
   *   e) clique simples na linha avança de nível
   */
  /**
   * TRILHA (item 0c) — "tela nova deve possuir link exclusivo para voltar ao
   * menu anterior". Cada nível anterior é clicável e leva direto para ele,
   * sem precisar apertar "Voltar" várias vezes.
   */
  const voltarNivel = (n: number) => {
    if (n <= 1) {
      setNivel(1)
      setEmp(null)
      setEmpNome('')
      setGrupo(null)
      setGrupoNome('')
      setNat(null)
      setNatNome('')
    } else if (n === 2) {
      setNivel(2)
      setGrupo(null)
      setGrupoNome('')
      setNat(null)
      setNatNome('')
    } else if (n === 3) {
      setNivel(3)
      setNat(null)
      setNatNome('')
    }
  }

  const trilha: TrilhaItem[] = [
    { label: 'Lojas', onClick: nivel > 1 ? () => voltarNivel(1) : undefined },
  ]
  if (nivel >= 2 && empNome)
    trilha.push({ label: empNome, onClick: nivel > 2 ? () => voltarNivel(2) : undefined })
  if (nivel >= 3 && grupoNome)
    trilha.push({ label: grupoNome, onClick: nivel > 3 ? () => voltarNivel(3) : undefined })
  if (nivel >= 4 && natNome) trilha.push({ label: natNome })

  return (
    <DrilldownModal
      titulo="Despesas — Casafruti"
      subtitulo={tituloNivel}
      trilha={trilha}
      onVoltar={nivel > 1 ? voltar : undefined}
      onFechar={onFechar}
      carregando={carregando}
      /**
       * NUVEM — URL CORRIGIDA EM 20/12/2026 (Rodada 4, item f)
       * =====================================================
       * A rota `/backend/v1/casafruti/despesas` NAO EXISTE: devolve
       * **HTTP 404 "File not found"** (medido). Por isso a nuvem nunca tinha
       * palavra nenhuma para mostrar — ela pedia a uma rota morta.
       *
       * A rota viva e a mesma que a grade usa: `grupos-arvore?despesas=...`.
       * Cada nivel pede o seu proprio recorte, entao a nuvem mostra as
       * palavras DAQUELE nivel (lojas no N1, grupos no N2, naturezas no N3),
       * e nao uma lista generica.
       *
       * Ressalva: durante o carregamento o `nuvemPalavras` (que vem das
       * linhas ja carregadas) e o caminho principal; esta URL e a rede de
       * seguranca para quando ainda nao ha linha nenhuma.
       */
      nuvemUrl={
        nivel === 1
          ? `${BASE}?despesas=n1&ano=${ano}&mes=${mes}&todasemp=1`
          : nivel === 2
            ? `${BASE}?despesas=n2&ano=${ano}&mes=${mes}&empresa=${emp}`
            : nivel === 3
              ? `${BASE}?despesas=n3&ano=${ano}&mes=${mes}&empresa=${emp}&grupo=${grupo}`
              : `${BASE}?despesas=n4&ano=${ano}&mes=${mes}&empresa=${emp}&nat=${nat}`
      }
      nuvemCampo={nivel === 1 ? 'loja' : nivel === 2 ? 'grupo' : 'natureza'}
      /**
       * PALAVRAS DA NUVEM — 02/12/2026
       * Uso as linhas que a tela JÁ carregou. Antes a nuvem disparava uma
       * consulta própria para a mesma rota pesada: durante o carregamento ela
       * ficava esperando a mesma resposta e não aparecia nunca — o efeito
       * prático era "a nuvem não funciona no Despesas".
       */
      /**
       * NUVEM POR VALOR — item K1 (04/12/2026)
       * Na tela de despesas o tamanho do hexágono acompanha o VALOR de cada
       * natureza/loja no mês, não a contagem de registros.
       */
      /**
       * NUVEM NOS 4 NÍVEIS — 20/12/2026 (item f, correção).
       * ===================================================
       * MEDIDO na tela: N1 20 palavras, N2 18, N3 18 — e **N4 ZERO**, com 3
       * documentos na grade. O dono pediu nuvem nos quatro níveis.
       *
       * CAUSA: a nuvem é desenhada DURANTE o carregamento (dentro da
       * `BarraProgresso`) a partir de `linhas`. No N4 `linhas` é a lista de
       * DOCUMENTOS, que só é preenchida no fim da requisição — durante a
       * espera ela está vazia, então a nuvem não tinha o que mostrar. E o
       * documento não tem `natureza`/`nome`/`empresa`: tem `numnota`,
       * `parceiro`, `data`. O mapa abaixo procurava campo que não existe.
       *
       * CORREÇÃO: (1) o N4 usa os campos certos do documento; (2) quando o
       * nível aberto ainda não tem linha, a nuvem usa o recorte do nível
       * ANTERIOR (`linhasAnteriores`), que é o que o usuário acabou de ver —
       * a área fica preenchida em vez de em branco.
       */
      nuvemPalavras={(nivel === 4 && linhas.length === 0 ? linhasAnteriores : linhas)
        .map((l: any) => ({
          texto: String(
            nivel === 4
              ? l?.parceiro || l?.numnota || l?.natureza || ''
              : l?.natureza || l?.nome || l?.empresa || l?.loja || '',
          ),
          valor: Number(l?.valor ?? l?.mes ?? l?.total ?? l?.vlr ?? 0),
        }))
        .filter((p) => p.texto)}
      nuvemRotulo={
        nivel === 1
          ? 'Lojas em carregamento'
          : nivel === 3
            ? 'Naturezas em carregamento'
            : 'Grupos de natureza em carregamento'
      }
      rotuloCarregando={
        nivel === 1
          ? 'Carregando lojas'
          : nivel === 2
            ? 'Carregando grupos de natureza'
            : nivel === 3
              ? 'Carregando naturezas'
              : 'Carregando documentos'
      }
      erro={erro}
      rodape={
        <>
          Fonte: TGFFIN (RECDESP -1, sem provisão) por DTVENC · árvore TGFNAT.CODNATPAI · orçamento
          TGFMET
        </>
      }
    >
      {orcamento === false && (
        <div
          className="px-3 py-1.5 text-[10px] leading-tight shrink-0"
          style={{ background: '#fffbeb', color: '#92400e' }}
        >
          <AlertTriangle className="h-3 w-3 inline mr-1" />
          Orçamento não cadastrado no ERP (TGFMET vazia): R$ Orçado e % Var Orçado ficam vazios até
          o cadastro. Despesa, M.A, A.A e % Receita Líquida estão completos.
        </div>
      )}

      <div className="flex-1 overflow-auto p-2">
        {/*
          FILTROS NO CANTO DIREITO — TAREFA OPEX a (21/12/2026).
          O DONO: "mover os botoes de filtro (periodo, colunas...) para o
          canto direito da grade". O grupo ja era um flex; faltava empurra-lo.
          `justify-end` leva Periodo, Colunas e Loja juntos para a direita,
          mantendo a ordem entre eles.
        */}
        <div className="mb-2 flex items-center justify-end gap-2">
          <FiltroPeriodoRange
            valor={range}
            onMudar={setRange}
            ano={ano}
            mes={mes}
            rotulo="Período"
          />
          {/* Botão Colunas — o grupo inteiro está alinhado à direita. */}
          <button
            type="button"
            onClick={() => setColunasAberto((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
            title="Mostrar, ocultar e renomear colunas"
          >
            <span aria-hidden>▦</span>
            Colunas
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAbreLoja((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
            >
              <span className="text-gray-500">Loja:</span>
              <span className="max-w-[190px] truncate font-medium">
                {emp
                  ? lojas.find((l) => l.codemp === emp)?.nome || empNome || 'Loja ' + emp
                  : 'Todas as lojas'}
              </span>
              <span className="text-gray-400">▾</span>
            </button>
            {abreLoja && (
              <div className="absolute z-30 mt-1 max-h-72 w-64 overflow-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setEmp(null)
                    setEmpNome('')
                    setNivel(1)
                    setAbreLoja(false)
                  }}
                  className={
                    'flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-teal-50 ' +
                    (emp === null ? 'font-semibold text-teal-700' : 'text-gray-700')
                  }
                >
                  Todas as lojas
                </button>
                {lojas.map((l) => (
                  <button
                    key={l.codemp}
                    type="button"
                    onClick={() => {
                      setEmp(l.codemp)
                      setEmpNome(l.nome)
                      setNivel(2)
                      setAbreLoja(false)
                    }}
                    className={
                      'flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-teal-50 ' +
                      (emp === l.codemp ? 'font-semibold text-teal-700' : 'text-gray-700')
                    }
                  >
                    <span className="truncate">
                      <span className="mr-1.5 tabular-nums text-gray-400">{l.codemp}</span>
                      {l.nome}
                    </span>
                    {emp === l.codemp && <span className="text-teal-600">✓</span>}
                  </button>
                ))}
                {!lojas.length && (
                  <div className="px-3 py-2 text-[11px] text-gray-400">Carregando lojas…</div>
                )}
              </div>
            )}
          </div>
        </div>
        {carregando ? (
          <div className="p-4">
            <BarraProgresso
              ativo={carregando}
              rotulo={
                nivel === 1
                  ? 'Carregando lojas'
                  : nivel === 2
                    ? 'Carregando grupos de natureza'
                    : nivel === 3
                      ? 'Carregando naturezas'
                      : 'Carregando documentos'
              }
              estimativaMs={30000}
              etapasConcluidas={nivel - 1}
              etapasTotal={4}
            />
          </div>
        ) : erro ? (
          <div className="p-4 text-[11px] text-red-600">{erro}</div>
        ) : nivel === 4 ? (
          <GridConfiguravel
            generico={null as unknown as DocDespesa}
            id="casafruti-despesas-doc"
            colunas={COLUNAS_DOC}
            linhas={docsVisiveis}
            menuColunas={colunasAberto}
            onFecharColunas={() => setColunasAberto(false)}
            chaveLinha={(d, i) => `${d.data}-${d.numnota}-${d.codparc}-${i}`}
            vazio="Nenhum documento no período."
            rodape={
              <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700" colSpan={5}>
                  TOTAL ({docsVisiveis.length} documentos)
                </td>
                <td className="px-1.5 py-2 text-right tabular-nums font-bold text-gray-900">
                  {brl(totalDocs)}
                </td>
              </tr>
            }
          />
        ) : (
          <GridConfiguravel
            generico={null as unknown as LinhaDespesa}
            id={`casafruti-despesas-n${nivel}`}
            colunas={colunas}
            linhas={linhas}
            menuColunas={colunasAberto}
            onFecharColunas={() => setColunasAberto(false)}
            chaveLinha={(l, i) => String(l.codemp ?? l.codgruponat ?? l.codnat ?? i) + '-' + i}
            vazio="Nenhuma despesa no período."
            onDoubleClickLinha={(l) => {
              if (nivel === 1) {
                setEmp(l.codemp || null)
                setEmpNome(l.loja || '')
                setNivel(2)
              } else if (nivel === 2) {
                setGrupo(l.codgruponat || null)
                setGrupoNome(l.grupo || '')
                setNivel(3)
              } else {
                setNat(l.codnat || null)
                setNatNome(l.natureza || '')
                setNivel(4)
              }
            }}
            /**
             * ITEM 12d + 12c: rodapé por coluna. Além de ficar FIXO (fora da
             * rolagem, correção do GridConfiguravel), ele precisa da célula
             * "Cód loja" — sem ela, todas as seguintes escorregariam uma
             * posição no nível 1 depois da coluna nova.
             */
            rodapePorColuna={{
              codemp: nivel === 1 ? `TOTAL (${linhas.length})` : undefined,
              nome: nivel === 1 ? undefined : `TOTAL (${linhas.length})`,
              orcado: totalOrc ? brl(totalOrc) : '—',
              mes: brl(total),
              var_orcado: totalOrc ? pctTxt(((total - totalOrc) / totalOrc) * 100) : '—',
              ma: brl(totalMa),
              var_ma: totalMa ? pctTxt(((total - totalMa) / totalMa) * 100) : '—',
              aa: brl(totalAa),
              var_aa: totalAa ? pctTxt(((total - totalAa) / totalAa) * 100) : '—',
              perc_receita: totalRL
                ? `${((total / totalRL) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
                : '—',
            }}
          />
        )}
      </div>
    </DrilldownModal>
  )
}
