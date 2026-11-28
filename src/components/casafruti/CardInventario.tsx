import { useEffect, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  ClipboardList,
  ArrowUpRight,
  ArrowDownRight,
  Package,
  CalendarDays,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { cn } from '@/lib/utils'

/**
 * CARD + DETALHE DE INVENTÁRIO — CASAFRUTI (27/11/2026)
 *
 * Pedido do dono:
 *  1) O CARD mostra só o consolidado: total de lojas, total de inventários,
 *     ajuste líquido (sobras − faltas), R$ Faltas e R$ Sobras. A lista fica
 *     no detalhe.
 *  2) No CABEÇALHO do detalhe, uma linha com R$ Ajuste a mais (sobras) e
 *     R$ Ajuste a menos (faltas).
 *
 * Regras de negócio (definidas pelo dono):
 *  · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
 *  · Cada loja tem a SUA data de último inventário — e o app mostra sempre
 *    esse último, mesmo que esteja fora do mês filtrado.
 *  · ADM's ficam fora; CD's participam.
 */

interface Consolidado {
  total_lojas: number
  total_inventarios: number
  total_itens: number
  total_divergencias: number
  faltas: number
  sobras: number
  ajuste_liquido: number
  calculado_em?: string
}

interface LojaInv {
  codemp: number
  empresa: string
  data: string
  itens: number
  faltas?: number | null
  sobras?: number | null
  ajuste_liquido?: number | null
  com_divergencia?: number | null
}

interface ItemInv {
  codprod: number
  descrprod: string
  descrgrupai?: string
  descrgrupo?: string
  qtd_sistema: number | null
  qtd_inventario: number | null
  saldo_final: number | null
  custo_unit: number | null
  div_qtd: number | null
  div_valor: number | null
  /** ITEM 7b — valor do estoque ANTES do inventário (qtd_sistema × custo).
   *  Hoje é derivado no front; quando o hook novo subir, vem do backend. */
  custo_antes?: number | null
  /** ITEM 7b — valor do estoque DEPOIS do inventário (qtd_inventario × custo) */
  custo_depois?: number | null
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Formato compacto para os cards do topo.
 *
 * ITEM 0 DO DONO: "corrigindo qualquer corte de exibição dos dados".
 * R$ -8.169.042,69 não cabe num card de 1/5 de tela sem estourar a linha;
 * o compacto cabe e a tela de detalhe mostra o valor por extenso.
 */
/**
 * Formato compacto para os cards do topo.
 *
 * O sinal fica ANTES do "R$" e o número sai em módulo — é a convenção
 * contábil brasileira (-R$ 8,2 Mi), e evita o texto quebrar em duas linhas
 * dentro de um card de 1/5 de tela.
 */
const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  const sinal = v < 0 ? '-' : ''
  if (abs >= 1_000_000)
    return `${sinal}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    })} Mi`
  if (abs >= 1_000)
    return `${sinal}R$ ${(abs / 1_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 0,
    })} mil`
  return brl(v)
}

const num = (v?: number | null, dec = 2) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

const dtBr = (iso?: string | null) => {
  if (!iso) return '—'
  const p = String(iso).slice(0, 10).split('-')
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso
}

export function CardInventarioCasafruti({ ano, mes }: { ano: number; mes: number }) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cons, setCons] = useState<Consolidado | null>(null)
  const [lojas, setLojas] = useState<LojaInv[]>([])
  const [ultima, setUltima] = useState<string | null>(null)
  const [adm, setAdm] = useState<string[]>([])
  const [aberto, setAberto] = useState(false)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await pb.send(`/backend/v1/casafruti/inventario?ano=${ano}&mes=${mes}`, {
          method: 'GET',
        })) as any
        if (!vivo) return
        setCons(r?.consolidado || null)
        setLojas(r?.empresas || [])
        setUltima(r?.ultima_data || null)
        setAdm(r?.adm_ignoradas || [])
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

  if (carregando)
    return (
      <div className="bg-white rounded-xl border p-5" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-center gap-2 text-gray-500 text-[12px]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Calculando o inventário das lojas…
        </div>
      </div>
    )

  if (erro)
    return (
      <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
        <div className="flex items-start gap-2 text-[12px] text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>Inventário: {erro}</span>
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
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="inline-flex items-center justify-center h-7 w-7 rounded-md shrink-0"
              style={{ background: '#f0fdf4', color: '#14532d' }}
            >
              <ClipboardList className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11.5px] font-bold text-gray-900 leading-tight">Inventário</div>
              <div className="text-[9.5px] text-gray-500 leading-tight">
                {cons ? `${cons.total_lojas} lojas` : '—'}
                {ultima ? ` · ${dtBr(ultima)}` : ''}
              </div>
            </div>
          </div>
        </div>

        {cons && (
          /* CORREÇÃO 27/11/2026 — o card cortava Faltas/Sobras/Líquido.
             O bloco de valores não tinha altura reservada e, com o card
             esticado pela grade (items-stretch), o texto era comprimido.
             Agora: espaço fixo por bloco, texto com `whitespace-nowrap` e
             fonte legível, e o rodapé não empurra mais nada. */
          <div className="mt-2 grid grid-cols-3 gap-1 shrink-0">
            <div className="rounded px-1.5 py-1.5 min-w-0" style={{ background: '#fef2f2' }}>
              <div className="text-[8px] font-semibold uppercase tracking-wide text-red-700 leading-none whitespace-nowrap">
                Faltas
              </div>
              <div className="text-[10px] font-bold text-red-800 tabular-nums leading-snug whitespace-nowrap mt-0.5">
                {brlMil(cons.faltas)}
              </div>
            </div>
            <div className="rounded px-1.5 py-1.5 min-w-0" style={{ background: '#f0fdf4' }}>
              <div className="text-[8px] font-semibold uppercase tracking-wide text-emerald-700 leading-none whitespace-nowrap">
                Sobras
              </div>
              <div className="text-[10px] font-bold text-emerald-800 tabular-nums leading-snug whitespace-nowrap mt-0.5">
                {brlMil(cons.sobras)}
              </div>
            </div>
            <div className="rounded px-1.5 py-1.5 min-w-0" style={{ background: '#f8fafc' }}>
              <div className="text-[8px] font-semibold uppercase tracking-wide text-gray-600 leading-none whitespace-nowrap">
                Líquido
              </div>
              <div
                className="text-[10px] font-bold tabular-nums leading-snug whitespace-nowrap mt-0.5"
                style={{ color: cons.ajuste_liquido < 0 ? '#b91c1c' : '#047857' }}
              >
                {brlMil(cons.ajuste_liquido)}
              </div>
            </div>
          </div>
        )}

        <div className="mt-auto pt-1 text-[8.5px] text-gray-400 leading-tight">
          Clique para ver por loja e por produto
        </div>
      </button>

      {aberto && (
        <DetalheInventario
          lojas={lojas}
          consolidado={cons}
          admIgnoradas={adm}
          onFechar={() => setAberto(false)}
        />
      )}
    </>
  )
}

function DetalheInventario({
  lojas,
  consolidado,
  admIgnoradas,
  onFechar,
}: {
  lojas: LojaInv[]
  consolidado: Consolidado | null
  admIgnoradas: string[]
  onFechar: () => void
}) {
  const [telaCheia, setTelaCheia] = useState(false)
  const [sel, setSel] = useState<LojaInv | null>(null)
  const [itens, setItens] = useState<ItemInv[] | null>(null)
  const [carregandoItens, setCarregandoItens] = useState(false)
  const [erroItens, setErroItens] = useState('')
  const [busca, setBusca] = useState('')

  const abrirLoja = async (l: LojaInv) => {
    if (sel?.codemp === l.codemp) {
      setSel(null)
      setItens(null)
      return
    }
    setSel(l)
    setItens(null)
    setErroItens('')
    setCarregandoItens(true)
    try {
      const r = (await pb.send(`/backend/v1/casafruti/inventario?empresa=${l.codemp}`, {
        method: 'GET',
      })) as any
      setItens(r?.itens || [])
    } catch (e: any) {
      setErroItens(e?.message || String(e))
    } finally {
      setCarregandoItens(false)
    }
  }

  // ITEM 7b — "R$ estoque antes" e "R$ estoque depois" do inventário.
  //
  // O hook do inventário já devolve `qtd_sistema`, `qtd_inventario` e
  // `custo_unit`, mas NÃO devolve os dois valores em reais. O hook novo está
  // pronto e bloqueado no deploy, então derivo aqui:
  //   antes  = qtd_sistema    × custo_unit
  //   depois = qtd_inventario × custo_unit
  // Quando o backend passar a mandar `custo_antes`/`custo_depois`, estes têm
  // precedência e o cálculo local vira fallback.
  const filtrados = (itens || [])
    .map((i) => ({
      ...i,
      custo_antes:
        i.custo_antes !== undefined && i.custo_antes !== null
          ? i.custo_antes
          : i.qtd_sistema !== null && i.custo_unit !== null
            ? i.qtd_sistema * i.custo_unit
            : null,
      custo_depois:
        i.custo_depois !== undefined && i.custo_depois !== null
          ? i.custo_depois
          : i.qtd_inventario !== null && i.custo_unit !== null
            ? i.qtd_inventario * i.custo_unit
            : null,
    }))
    .filter((i) =>
      busca
        ? String(i.descrprod || '')
            .toLowerCase()
            .includes(busca.toLowerCase())
        : true,
    )

  // ==========================================================================
  // ITENS 7b, 7c e 0 (28/11/2026)
  //
  // 7b) "Inserir coluna com R$ estoque antes e coluna com R$ Depois do
  //      inventário" → `custo_antes` e `custo_depois`, derivados acima de
  //      quantidade × custo unitário (o hook que traria pronto está bloqueado).
  // 7c) "As colunas da tela detalhe devem ser reorganizáveis, redimensionáveis,
  //      ordenáveis e podem ser exibidas/ocultadas/renomeadas por botão no
  //      canto superior direito" → GridConfiguravel faz as quatro coisas.
  // 0)  Rodapé de TOTAL com somatório por coluna.
  //
  // A lista fica AQUI (e não no módulo) porque o rodapé depende de `filtrados`,
  // que é estado do componente — buscar/filtrar recalcula o total na hora.
  // ==========================================================================
  const COLUNAS_INV: ColunaGrid<ItemInv>[] = [
    {
      key: 'codprod',
      titulo: 'Cód',
      largura: 90,
      min: 70,
      fixa: true,
      render: (i) => <span className="tabular-nums text-gray-500">{i.codprod}</span>,
      valorOrdenacao: (i) => i.codprod,
    },
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 300,
      min: 160,
      render: (i) => (
        <span className="text-gray-900 truncate block" title={i.descrprod}>
          {i.descrprod}
        </span>
      ),
      valorOrdenacao: (i) => i.descrprod,
    },
    {
      key: 'qtd_sistema',
      titulo: 'Sist.',
      largura: 88,
      min: 65,
      alinhamento: 'right',
      render: (i) => <span className="tabular-nums text-gray-600">{num(i.qtd_sistema)}</span>,
      valorOrdenacao: (i) => i.qtd_sistema,
    },
    {
      key: 'qtd_inventario',
      titulo: 'Invent.',
      largura: 92,
      min: 68,
      alinhamento: 'right',
      render: (i) => <span className="tabular-nums text-gray-600">{num(i.qtd_inventario)}</span>,
      valorOrdenacao: (i) => i.qtd_inventario,
    },
    {
      key: 'div_qtd',
      titulo: 'Div. qtd',
      largura: 88,
      min: 65,
      alinhamento: 'right',
      render: (i) => (
        <span
          className="tabular-nums font-semibold"
          style={{ color: (i.div_qtd || 0) < 0 ? '#b91c1c' : '#047857' }}
        >
          {num(i.div_qtd)}
        </span>
      ),
      valorOrdenacao: (i) => i.div_qtd,
    },
    {
      key: 'custo_antes',
      titulo: 'R$ Estoque antes',
      largura: 138,
      min: 100,
      alinhamento: 'right',
      render: (i) => (
        <span className="tabular-nums text-gray-700">
          {i.custo_antes === null || i.custo_antes === undefined ? '—' : brl(i.custo_antes)}
        </span>
      ),
      valorOrdenacao: (i) => i.custo_antes,
    },
    {
      key: 'custo_depois',
      titulo: 'R$ Estoque depois',
      largura: 144,
      min: 105,
      alinhamento: 'right',
      render: (i) => (
        <span className="tabular-nums text-gray-700">
          {i.custo_depois === null || i.custo_depois === undefined ? '—' : brl(i.custo_depois)}
        </span>
      ),
      valorOrdenacao: (i) => i.custo_depois,
    },
    {
      key: 'custo_unit',
      titulo: 'Custo un.',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (i) => <span className="tabular-nums text-gray-600">{brl(i.custo_unit)}</span>,
      valorOrdenacao: (i) => i.custo_unit,
    },
    {
      key: 'div_valor',
      titulo: 'Div. valor',
      largura: 118,
      min: 90,
      alinhamento: 'right',
      render: (i) => (
        <span
          className="tabular-nums font-semibold"
          style={{ color: (i.div_valor || 0) < 0 ? '#b91c1c' : '#047857' }}
        >
          {brl(i.div_valor)}
        </span>
      ),
      valorOrdenacao: (i) => i.div_valor,
    },
  ]

  const somarInv = (campo: 'qtd_sistema' | 'qtd_inventario' | 'div_qtd' | 'custo_antes' | 'custo_depois' | 'div_valor') =>
    filtrados.reduce((a, i) => a + ((i[campo] as number) || 0), 0)

  const rodapeInv = (lista: ItemInv[]) => (
    <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
      <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
        TOTAL ({lista.length} itens)
      </td>
      <td className="px-2 py-2" />
      <td className="px-2 py-2 text-right tabular-nums text-gray-600">{num(somarInv('qtd_sistema'), 0)}</td>
      <td className="px-2 py-2 text-right tabular-nums text-gray-600">
        {num(somarInv('qtd_inventario'), 0)}
      </td>
      <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
        {num(somarInv('div_qtd'), 0)}
      </td>
      <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
        {brl(somarInv('custo_antes'))}
      </td>
      <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
        {brl(somarInv('custo_depois'))}
      </td>
      <td className="px-2 py-2" />
      <td className="px-2 py-2 text-right tabular-nums font-bold" style={{ color: '#b91c1c' }}>
        {brl(somarInv('div_valor'))}
      </td>
    </tr>
  )

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
      onClick={onFechar}
    >
      <div
        className={cn(
          'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
          telaCheia ? 'max-w-none h-screen rounded-none' : 'max-w-[1100px] max-h-[88vh] rounded-lg',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* -------- CABEÇALHO -------- */}
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <ClipboardList className="h-4 w-4" style={{ color: '#14532d' }} />
                Inventário — Casafruti
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {lojas.length} lojas · último inventário de cada uma (o mais recente, mesmo fora do
                mês filtrado)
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

          {/*
            ITENS 7a e 7d (28/11/2026) — O RESUMO SEGUE A LINHA CLICADA
            "os dados no resumo do cabeçalho devem se referir ao filtro/loja/
             linha clicada"
            ANTES: o cabeçalho sempre mostrava o CONSOLIDADO das 11 lojas, mesmo
            com uma loja aberta — o dono lia o total da rede achando que era a
            loja. Agora, quando há loja selecionada, o resumo passa a ser dela e
            o título diz de quem é; sem seleção, volta ao consolidado.
          */}
          {(sel || consolidado) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px]">
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                style={{
                  background: sel ? '#fef3c7' : '#f3f4f6',
                  color: sel ? '#92400e' : '#4b5563',
                }}
              >
                {sel
                  ? `Loja selecionada: ${sel.codemp} · ${sel.empresa}`
                  : `Consolidado · ${lojas.length} lojas`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ArrowDownRight className="h-3.5 w-3.5 text-red-600" />
                <span className="text-gray-600">Ajuste a menos (faltas):</span>
                <strong className="tabular-nums text-red-700">
                  {sel
                    ? sel.faltas === null || sel.faltas === undefined
                      ? '—'
                      : brl(sel.faltas)
                    : consolidado
                      ? brl(consolidado.faltas)
                      : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-gray-600">Ajuste a mais (sobras):</span>
                <strong className="tabular-nums text-emerald-700">
                  {sel
                    ? sel.sobras === null || sel.sobras === undefined
                      ? '—'
                      : brl(sel.sobras)
                    : consolidado
                      ? brl(consolidado.sobras)
                      : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="text-gray-600">Líquido:</span>
                <strong
                  className="tabular-nums"
                  style={{
                    color:
                      (sel ? sel.ajuste_liquido : consolidado?.ajuste_liquido) == null
                        ? '#9ca3af'
                        : ((sel ? sel.ajuste_liquido : consolidado?.ajuste_liquido) as number) < 0
                          ? '#b91c1c'
                          : '#047857',
                  }}
                >
                  {sel
                    ? sel.ajuste_liquido === null || sel.ajuste_liquido === undefined
                      ? '—'
                      : brl(sel.ajuste_liquido)
                    : consolidado
                      ? brl(consolidado.ajuste_liquido)
                      : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-gray-500">
                <Package className="h-3.5 w-3.5" />
                <span className="tabular-nums">
                  {sel ? num(sel.itens, 0) : num(consolidado?.total_itens, 0)} itens
                </span>
                <span className="text-gray-300">|</span>
                <span className="tabular-nums">
                  {sel
                    ? `${num(
                        (itens || []).filter(
                          (i) => (i.div_qtd || 0) !== 0 || (i.div_valor || 0) !== 0,
                        ).length,
                        0,
                      )} com divergência`
                    : `${num(consolidado?.total_divergencias, 0)} com divergência`}
                </span>
              </span>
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
                    style={{ width: '30%' }}
                  >
                    Loja
                  </th>
                  <th
                    className="text-center px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '13%' }}
                  >
                    Último inventário
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '9%' }}
                  >
                    Itens
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '13%' }}
                  >
                    Faltas
                  </th>
                  <th
                    className="text-right px-2 py-2 font-semibold text-gray-600"
                    style={{ width: '13%' }}
                  >
                    Sobras
                  </th>
                  <th
                    className="text-right px-3 py-2 font-semibold text-gray-600"
                    style={{ width: '16%' }}
                  >
                    Ajuste líquido
                  </th>
                </tr>
              </thead>
              <tbody>
                {lojas.map((l) => (
                  <tr
                    key={l.codemp}
                    className="hover:bg-gray-50 cursor-pointer"
                    style={{ borderBottom: '1px solid #f3f4f6' }}
                    onClick={() => void abrirLoja(l)}
                  >
                    <td className="px-3 py-1.5 text-gray-500 tabular-nums">{l.codemp}</td>
                    <td className="px-2 py-1.5 text-gray-900 font-medium truncate">{l.empresa}</td>
                    <td className="px-2 py-1.5 text-center text-gray-600 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3 w-3 text-gray-400" />
                        {dtBr(l.data)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">
                      {num(l.itens, 0)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-red-700">
                      {l.faltas === null || l.faltas === undefined ? '—' : brl(l.faltas)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-emerald-700">
                      {l.sobras === null || l.sobras === undefined ? '—' : brl(l.sobras)}
                    </td>
                    <td
                      className="px-3 py-1.5 text-right tabular-nums font-semibold"
                      style={{
                        color:
                          l.ajuste_liquido === null || l.ajuste_liquido === undefined
                            ? '#9ca3af'
                            : l.ajuste_liquido < 0
                              ? '#b91c1c'
                              : '#047857',
                      }}
                    >
                      {l.ajuste_liquido === null || l.ajuste_liquido === undefined
                        ? '—'
                        : brl(l.ajuste_liquido)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {sel && (
            <div className="p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="text-[12px]">
                  <span className="font-bold text-gray-900">{sel.empresa}</span>
                  <span className="text-gray-500">
                    {' '}
                    · inventário de {dtBr(sel.data)} · {num(sel.itens, 0)} itens
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar produto…"
                    className="h-7 px-2 rounded border text-[11px] w-56"
                    style={{ borderColor: '#d1d5db' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSel(null)
                      setItens(null)
                      setBusca('')
                    }}
                    className="h-7 px-2 rounded border text-[11px] text-gray-600 hover:bg-gray-50"
                    style={{ borderColor: '#d1d5db' }}
                  >
                    ← Voltar às lojas
                  </button>
                </div>
              </div>

              {carregandoItens && (
                <div className="flex items-center gap-2 py-10 justify-center text-[12px] text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando os itens do inventário…
                </div>
              )}

              {erroItens && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroItens}
                </div>
              )}

              {!carregandoItens && itens && (
                <GridConfiguravel
                  generico={null as unknown as ItemInv}
                  id={'casafruti-inventario-' + sel.codemp}
                  linhas={filtrados}
                  alturaMax={520}
                  chaveLinha={(i) => String(i.codprod)}
                  vazio="Nenhum item no inventário desta loja."
                  rodape={rodapeInv(filtrados)}
                  colunas={COLUNAS_INV}
                />
                  {/* tabela antiga abaixo, removida do fluxo */}
                  <table className="hidden w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                    <thead className="sticky top-0 bg-gray-50">
                      <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '6%' }}
                        >
                          Cód
                        </th>
                        <th
                          className="text-left px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '38%' }}
                        >
                          Produto
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '9%' }}
                        >
                          Sist.
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '9%' }}
                        >
                          Invent.
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '9%' }}
                        >
                          Div. qtd
                        </th>
                        <th
                          className="text-right px-1 py-1.5 font-semibold text-gray-600"
                          style={{ width: '9%' }}
                        >
                          Custo un.
                        </th>
                        <th
                          className="text-right px-2 py-1.5 font-semibold text-gray-600"
                          style={{ width: '10%' }}
                        >
                          Div. valor
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtrados.slice(0, 500).map((i) => (
                        <tr key={i.codprod} style={{ borderBottom: '1px solid #f9fafb' }}>
                          <td className="px-2 py-1 text-gray-500 tabular-nums">{i.codprod}</td>
                          <td className="px-2 py-1 text-gray-900 truncate" title={i.descrprod}>
                            {i.descrprod}
                          </td>
                          <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                            {num(i.qtd_sistema)}
                          </td>
                          <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                            {num(i.qtd_inventario)}
                          </td>
                          <td
                            className="px-1 py-1 text-right tabular-nums font-semibold"
                            style={{ color: (i.div_qtd || 0) < 0 ? '#b91c1c' : '#047857' }}
                          >
                            {num(i.div_qtd)}
                          </td>
                          <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                            {brl(i.custo_unit)}
                          </td>
                          <td
                            className="px-2 py-1 text-right tabular-nums font-semibold"
                            style={{ color: (i.div_valor || 0) < 0 ? '#b91c1c' : '#047857' }}
                          >
                            {brl(i.div_valor)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filtrados.length > 500 && (
                    <div className="text-[10px] text-gray-400 py-2 text-center">
                      Mostrando 500 de {num(filtrados.length, 0)} itens — use a busca para refinar.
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
            Fonte: Sankhya Casafruti · TGFCTE (sequências 1 e 2) · custo CFSA_GET_CUSTO_MEDIO_GER
          </span>
          <span>Cada empresa = uma loja · ADM's excluídas</span>
        </div>
      </div>
    </div>
  )
}
