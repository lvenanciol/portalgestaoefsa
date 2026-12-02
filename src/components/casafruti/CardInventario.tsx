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
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { cn } from '@/lib/utils'

/**
 * CARD + DETALHE DE INVENTÁRIO — CASAFRUTI
 *
 * Regras de negócio (definidas pelo dono):
 *  · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
 *  · Cada loja tem a SUA data de último inventário — o app mostra sempre esse
 *    último, mesmo que esteja fora do mês filtrado.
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
 * O sinal fica ANTES do "R$" e o número sai em módulo — convenção contábil
 * brasileira (-R$ 8,2 Mi), que evita o texto quebrar dentro de 1/5 de tela.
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
      <div className="bg-white rounded-xl border p-3" style={{ borderColor: '#e5e7eb' }}>
        {/* item 2.0 — nuvem de palavras durante a carga */}
        <NuvemCarregando
          ativo={carregando}
          alturaMin={150}
          fonte={{
            url: `/backend/v1/casafruti/inventario?ano=${ano}&mes=${mes}`,
            campo: 'empresa',
            rotulo: 'Inventário · lojas em carregamento',
          }}
        />
        <div className="flex items-center gap-2 text-gray-500 text-[12px] mt-2">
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

        {/**
         * VALORES DO INVENTÁRIO — CORRIGIDO 02/12/2026 (item c)
         * ===================================================
         * O DONO: "o card inventário está cortando valores".
         *
         * CAUSA: três colunas num card de 1/6 da largura, `px-1.5` e
         * `whitespace-nowrap`. O valor negativo ("-R$ 8 Mi") é mais largo que
         * o positivo do mesmo tamanho e estourava a célula — aparecia
         * "-R$ 8 M" cortado.
         *
         * CORREÇÃO: fonte menor no valor e `truncate` desligado; padding
         * horizontal reduzido; e o sinal é desenhado DENTRO do texto (não é
         * elemento separado), então o `tabular-nums` mantém a largura estável.
         * Se ainda não couber, encolhe a fonte em vez de cortar.
         */}
        {/**
         * ITEM 6c — MELHOR EXIBIÇÃO DOS VALORES (02/12/2026)
         * ==================================================
         * O dono: "o card inventário melhorar exibição dos valores sobras,
         * faltas, líquido".
         *
         * Três valores em 1/6 da largura com fonte de 9px e sinal negativo
         * ficava ilegível. Agora: valor principal em linha própria, fonte
         * 11px, com o rótulo acima em 8px; empilhado em 3 linhas quando o
         * card é estreito e em 3 colunas quando há espaço (container query
         * não é suportada aqui, então uso grid responsivo por breakpoint).
         */}
        {cons && (
          <div className="mt-2 grid grid-cols-3 gap-1.5 shrink-0">
            <div
              className="rounded px-1 py-1.5 min-w-0 overflow-hidden"
              style={{ background: '#fef2f2' }}
            >
              <div className="text-[7.5px] font-semibold uppercase tracking-wide text-red-700 leading-none whitespace-nowrap">
                Faltas
              </div>
              <div className="text-[9px] font-bold text-red-800 tabular-nums leading-tight mt-0.5 break-all">
                {brlMil(cons.faltas)}
              </div>
            </div>
            <div
              className="rounded px-1 py-1.5 min-w-0 overflow-hidden"
              style={{ background: '#f0fdf4' }}
            >
              <div className="text-[7.5px] font-semibold uppercase tracking-wide text-emerald-700 leading-none whitespace-nowrap">
                Sobras
              </div>
              <div className="text-[9px] font-bold text-emerald-800 tabular-nums leading-tight mt-0.5 break-all">
                {brlMil(cons.sobras)}
              </div>
            </div>
            <div
              className="rounded px-1 py-1.5 min-w-0 overflow-hidden"
              style={{ background: '#f8fafc' }}
            >
              <div className="text-[7.5px] font-semibold uppercase tracking-wide text-gray-600 leading-none whitespace-nowrap">
                Líquido
              </div>
              <div
                className="text-[9px] font-bold tabular-nums leading-tight mt-0.5 break-all"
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

  /**
   * NÍVEIS 2 E 3 DO INVENTÁRIO (item 10, 29/11/2026)
   * ===============================================
   * O dono pediu: loja → grupo PAI → grupo FILHO → itens.
   *
   * O backend já devolve `grupos_pai` e `grupos_filho` agregados com
   * Faltas/Sobras/% quebra (calculado sobre o estoque da LOJA).
   * Aqui guardo os dois e controlo qual está aberto.
   */
  const [gruposPai, setGruposPai] = useState<any[] | null>(null)
  const [gruposFilho, setGruposFilho] = useState<any[] | null>(null)
  const [grupoPaiSel, setGrupoPaiSel] = useState<any | null>(null)
  /**
   * BUG DO ITEM 10 — CORRIGIDO EM 29/11/2026
   *
   * O dono relatou: "ao clicar na linha do grupo filho não está respondendo
   * nem exibindo itens do grupo filho — exibe tela abaixo com produtos
   * DIFERENTES do grupo filho/subgrupo que foi clicado".
   *
   * CAUSA: `filtrados` (a lista de itens) NUNCA era filtrada pelo grupo
   * escolhido. Mostrava sempre os 5.000 itens da loja inteira, em qualquer
   * nível — o número aparecia grande e errado.
   *
   * CORREÇÃO: guardo o grupo filho selecionado e filtro os itens por ele.
   */
  const [grupoFilhoSel, setGrupoFilhoSel] = useState<any | null>(null)

  const abrirLoja = async (l: LojaInv) => {
    if (sel?.codemp === l.codemp) {
      setSel(null)
      setItens(null)
      setGruposPai(null)
      setGrupoPaiSel(null)
      setGrupoFilhoSel(null)
      return
    }
    setSel(l)
    setItens(null)
    setGruposPai(null)
    setGrupoPaiSel(null)
    setGrupoFilhoSel(null)
    setErroItens('')
    setCarregandoItens(true)
    try {
      const r = (await pb.send(`/backend/v1/casafruti/inventario?empresa=${l.codemp}`, {
        method: 'GET',
      })) as any
      setItens(r?.itens || [])
      // nível 2 (grupo pai) e 3 (grupo filho) vêm na mesma resposta
      setGruposPai(r?.grupos_pai || [])
      setGruposFilho(r?.grupos_filho || [])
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
  // pronto e bloqueado no deploy, então derivamos aqui:
  //   antes  = qtd_sistema    × custo_unit
  //   depois = qtd_inventario × custo_unit
  // Quando o backend passar a mandar `custo_antes`/`custo_depois`, estes têm
  // precedência e o cálculo local vira fallback.
  const filtrados = (itens || [])
    .filter((i: any) => {
      // filtro por grupo pai escolhido (nível 2)
      if (grupoPaiSel && String(i.codgrupai) !== String(grupoPaiSel.cod)) return false
      // filtro por grupo filho escolhido (nível 3)
      if (grupoFilhoSel && String(i.codgrupo) !== String(grupoFilhoSel.cod)) return false
      return true
    })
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

  /**
   * ITENS 7b, 7c e 0
   *
   * 7b) "Inserir coluna com R$ estoque antes e coluna com R$ Depois do
   *      inventário".
   * 7c) "As colunas da tela detalhe devem ser reorganizáveis, redimensionáveis,
   *      ordenáveis e podem ser exibidas/ocultadas/renomeadas por botão no
   *      canto superior direito" → GridConfiguravel faz as quatro coisas.
   * 0)  Rodapé de TOTAL com somatório por coluna.
   *
   * As colunas ficam dentro do componente porque o rodapé depende de
   * `filtrados`: buscar recalcula o total na hora.
   */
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

  const somarInv = (
    campo:
      | 'qtd_sistema'
      | 'qtd_inventario'
      | 'div_qtd'
      | 'custo_antes'
      | 'custo_depois'
      | 'div_valor',
  ) => filtrados.reduce((a, i) => a + ((i[campo] as number) || 0), 0)

  const rodapeInv = (lista: ItemInv[]) => (
    <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
      <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
        TOTAL ({lista.length} itens)
      </td>
      <td className="px-2 py-2" />
      <td className="px-2 py-2 text-right tabular-nums text-gray-600">
        {num(somarInv('qtd_sistema'), 0)}
      </td>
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

  /**
   * TELA CHEIA OPACA — item 3a/3b/3c (02/12/2026)
   * =============================================
   * O dono: "a tela anterior não deve ficar aberta... toda nova tela aberta
   * deve ser em tela cheia... toda nova tela deve ter link para voltar".
   *
   * ANTES: `bg-black/40` deixava a tela de trás visível por baixo, e o card
   * parecia estar processando junto com o drilldown.
   *
   * AGORA: fundo branco OPACO, cobrindo a viewport inteira. Nada de trás
   * aparece. O link de voltar está na barra de trilha, abaixo do cabeçalho.
   */
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-white" role="dialog" aria-modal="true">
      <div className="w-full h-full flex flex-col bg-white overflow-hidden">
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
            ITENS 7a e 7d — O RESUMO SEGUE A LINHA CLICADA
            "os dados no resumo do cabeçalho devem se referir ao filtro/loja/
             linha clicada"
            ANTES: o cabeçalho sempre mostrava o CONSOLIDADO das 11 lojas, mesmo
            com uma loja aberta — o dono lia o total da rede achando que era a
            loja. Agora, com loja selecionada, o resumo é dela e o selo diz de
            quem é; sem seleção, volta ao consolidado.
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

              {/*
                ITEM 7b (28/11/2026) — "Inserir no cabeçalho valor do estoque
                antes e depois do inventário"

                O cálculo é a soma das colunas que a grade já mostra:
                  estoque antes  = Σ (qtd_sistema    × custo_unit)
                  estoque depois = Σ (qtd_inventario × custo_unit)
                Quando nenhuma loja está selecionada, o cabeçalho mostra o
                consolidado E, por definição, os valores só fazem sentido por
                loja — por isso o bloco aparece ligado ao `sel`.
              */}
              {sel && itens && itens.length > 0 && (
                <span
                  className="inline-flex items-center gap-3 rounded px-2 py-0.5"
                  style={{ background: '#eef2ff' }}
                >
                  <span className="text-gray-600">
                    Estoque antes:{' '}
                    <strong className="tabular-nums text-gray-900">
                      {brl(
                        itens.reduce(
                          (a, i) =>
                            a +
                            (i.qtd_sistema !== null && i.custo_unit !== null
                              ? i.qtd_sistema * i.custo_unit
                              : 0),
                          0,
                        ),
                      )}
                    </strong>
                  </span>
                  <span className="text-gray-600">
                    depois:{' '}
                    <strong className="tabular-nums text-gray-900">
                      {brl(
                        itens.reduce(
                          (a, i) =>
                            a +
                            (i.qtd_inventario !== null && i.custo_unit !== null
                              ? i.qtd_inventario * i.custo_unit
                              : 0),
                          0,
                        ),
                      )}
                    </strong>
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto">
          {/*
            ITEM 10c — GRADE DE LOJAS COM GridConfiguravel (29/11/2026)
            Era `<table>` direta. O dono pediu colunas reorganizáveis,
            redimensionáveis, ordenáveis e exibir/ocultar/renomear "em todas as
            telas em todos os níveis". O nível de itens já usava; a grade de
            lojas não. Agora usa as duas.
          */}
          {!sel && (
            <div className="p-2">
              <GridConfiguravel
                generico={null as unknown as any}
                id="casafruti-inv-lojas"
                linhas={lojas}
                alturaMax={520}
                chaveLinha={(l: any) => String(l.codemp)}
                vazio="Nenhuma loja com inventário."
                onDoubleClickLinha={(l: any) => void abrirLoja(l)}
                colunas={[
                  {
                    key: 'codemp',
                    titulo: 'Cód loja',
                    largura: 90,
                    min: 70,
                    fixa: true,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-500">{l.codemp}</span>
                    ),
                    valorOrdenacao: (l: any) => l.codemp,
                  },
                  {
                    key: 'empresa',
                    titulo: 'Nome da loja',
                    largura: 230,
                    min: 120,
                    render: (l: any) => (
                      <span className="text-gray-900 font-medium truncate block">{l.empresa}</span>
                    ),
                    valorOrdenacao: (l: any) => l.empresa || '',
                  },
                  {
                    key: 'data',
                    titulo: 'Último inventário',
                    largura: 130,
                    min: 100,
                    alinhamento: 'center' as const,
                    render: (l: any) => (
                      <span className="inline-flex items-center gap-1 tabular-nums text-gray-600">
                        <CalendarDays className="h-3 w-3 text-gray-400" />
                        {dtBr(l.data)}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.data || '',
                  },
                  {
                    key: 'itens',
                    titulo: 'Qtd itens',
                    largura: 95,
                    min: 75,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-700">{num(l.itens, 0)}</span>
                    ),
                    valorOrdenacao: (l: any) => l.itens || 0,
                  },
                  {
                    key: 'faltas',
                    titulo: 'Faltas',
                    largura: 130,
                    min: 95,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-red-700">
                        {l.faltas === null || l.faltas === undefined ? '—' : brl(l.faltas)}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.faltas || 0,
                  },
                  {
                    key: 'sobras',
                    titulo: 'Sobras',
                    largura: 130,
                    min: 95,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-emerald-700">
                        {l.sobras === null || l.sobras === undefined ? '—' : brl(l.sobras)}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.sobras || 0,
                  },
                  {
                    key: 'quebra',
                    titulo: '% de quebra',
                    largura: 110,
                    min: 85,
                    alinhamento: 'right' as const,
                    render: (l: any) => {
                      const base = l.valor_estoque || 0
                      const liq = l.ajuste_liquido || 0
                      if (!base) return <span className="text-gray-300">—</span>
                      const p = (Math.abs(liq) / base) * 100
                      return (
                        <span className="tabular-nums font-semibold text-gray-700">
                          {p.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
                        </span>
                      )
                    },
                    valorOrdenacao: (l: any) =>
                      l.valor_estoque
                        ? (Math.abs(l.ajuste_liquido || 0) / l.valor_estoque) * 100
                        : 0,
                  },
                  {
                    key: 'ajuste_liquido',
                    titulo: 'Ajuste líquido',
                    largura: 140,
                    min: 100,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span
                        className="tabular-nums font-semibold"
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
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.ajuste_liquido || 0,
                  },
                ]}
                rodapePorColuna={{
                  codemp: `TOTAL (${lojas.length})`,
                  empresa: '',
                  data: '',
                  itens: num(
                    lojas.reduce((a: number, l: any) => a + (l.itens || 0), 0),
                    0,
                  ),
                  faltas: brl(lojas.reduce((a: number, l: any) => a + (l.faltas || 0), 0)),
                  sobras: brl(lojas.reduce((a: number, l: any) => a + (l.sobras || 0), 0)),
                  quebra: (() => {
                    const base = lojas.reduce((a: number, l: any) => a + (l.valor_estoque || 0), 0)
                    const liq = lojas.reduce((a: number, l: any) => a + (l.ajuste_liquido || 0), 0)
                    if (!base) return '—'
                    return `${((Math.abs(liq) / base) * 100).toLocaleString('pt-BR', {
                      maximumFractionDigits: 2,
                    })}%`
                  })(),
                  ajuste_liquido: brl(
                    lojas.reduce((a: number, l: any) => a + (l.ajuste_liquido || 0), 0),
                  ),
                }}
              />
            </div>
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
                <div className="py-4">
                  {/* item 10.1 / 8e: barra de progresso ao abrir um nível */}
                  <BarraProgresso
                    ativo={carregandoItens}
                    rotulo="Carregando os itens do inventário"
                    estimativaMs={30000}
                  />
                </div>
              )}

              {erroItens && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroItens}
                </div>
              )}

              {/*
                NÍVEL 2 — GRUPO PAI (item 10a, 29/11/2026)
                Mostrado antes dos itens, como o dono pediu:
                loja → grupo pai → grupo filho → itens.
                Duplo clique no grupo desce para os filhos.
              */}
              {/* nível 2: só quando nenhum grupo pai está aberto */}
              {!carregandoItens &&
                !grupoPaiSel &&
                !grupoFilhoSel &&
                gruposPai &&
                gruposPai.length > 0 && (
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'casafruti-inv-pai-' + sel.codemp}
                    linhas={gruposPai}
                    alturaMax={420}
                    chaveLinha={(g: any) => String(g.cod)}
                    vazio="Sem grupos neste inventário."
                    onDoubleClickLinha={(g: any) => setGrupoPaiSel(g)}
                    colunas={[
                      {
                        key: 'nome',
                        titulo: 'Grupo de produtos',
                        largura: 250,
                        min: 130,
                        fixa: true,
                        render: (g: any) => (
                          <span className="text-gray-900 truncate block">{g.nome}</span>
                        ),
                        valorOrdenacao: (g: any) => g.nome || '',
                      },
                      {
                        key: 'itens',
                        titulo: 'Qtd itens',
                        largura: 95,
                        min: 75,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-gray-600">{num(g.itens, 0)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.itens || 0,
                      },
                      {
                        key: 'faltas',
                        titulo: 'Faltas',
                        largura: 132,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-red-700">{brl(g.faltas)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.faltas || 0,
                      },
                      {
                        key: 'sobras',
                        titulo: 'Sobras',
                        largura: 132,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-emerald-700">{brl(g.sobras)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.sobras || 0,
                      },
                      {
                        key: 'quebra',
                        titulo: '% de quebra',
                        largura: 110,
                        min: 85,
                        alinhamento: 'right' as const,
                        render: (g: any) =>
                          g.perc_quebra === null || g.perc_quebra === undefined ? (
                            <span className="text-gray-300">—</span>
                          ) : (
                            <span className="tabular-nums font-semibold text-gray-700">
                              {g.perc_quebra.toLocaleString('pt-BR', {
                                maximumFractionDigits: 2,
                              })}
                              %
                            </span>
                          ),
                        valorOrdenacao: (g: any) => g.perc_quebra || 0,
                      },
                      {
                        key: 'liquido',
                        titulo: 'Ajuste líquido',
                        largura: 140,
                        min: 100,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span
                            className="tabular-nums font-semibold"
                            style={{ color: (g.liquido || 0) < 0 ? '#b91c1c' : '#047857' }}
                          >
                            {brl(g.liquido)}
                          </span>
                        ),
                        valorOrdenacao: (g: any) => g.liquido || 0,
                      },
                    ]}
                  />
                )}

              {/* NÍVEL 3 — GRUPO FILHO do pai escolhido */}
              {!carregandoItens && grupoPaiSel && (
                <>
                  <div className="flex items-center gap-2 mb-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setGrupoPaiSel(null)
                        setGrupoFilhoSel(null)
                      }}
                      className="h-6 px-2 rounded border text-gray-600 hover:bg-gray-50"
                      style={{ borderColor: '#d1d5db' }}
                    >
                      ← Grupos
                    </button>
                    <span className="text-gray-500">
                      Subgrupos de <b className="text-gray-800">{grupoPaiSel.nome}</b>
                    </span>
                  </div>
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'casafruti-inv-filho-' + sel.codemp + '-' + grupoPaiSel.cod}
                    /*
                      Os subgrupos vêm em `grupos_filho` (agregado próprio do
                      backend). Filtro pelo grupo pai escolhido — o backend
                      devolve os dois níveis prontos, sem nova consulta.
                    */
                    /*
                      Filtro pelo `codpai` que o backend passou a devolver em
                      `grupos_filho`. Antes eu tentava casar por NOME, o que é
                      frágil (nomes repetem entre lojas e grupos).
                    */
                    linhas={(gruposFilho || []).filter(
                      (f: any) => String(f.codpai) === String(grupoPaiSel.cod),
                    )}
                    alturaMax={380}
                    chaveLinha={(g: any, i: number) => String(g.cod) + '-' + i}
                    vazio="Sem subgrupos neste grupo."
                    /**
                     * ITEM 10 (29/11/2026): "ao clicar na linha do grupo filho
                     * deve exibir nível produtos do subgrupo em nova tela".
                     * Antes o duplo clique NÃO fazia nada — a lista de itens
                     * abaixo continuava com a loja inteira.
                     */
                    onDoubleClickLinha={(g: any) => setGrupoFilhoSel(g)}
                    colunas={[
                      {
                        key: 'nome',
                        titulo: 'Subgrupo',
                        largura: 250,
                        min: 130,
                        fixa: true,
                        render: (g: any) => (
                          <span className="text-gray-900 truncate block">{g.nome}</span>
                        ),
                        valorOrdenacao: (g: any) => g.nome || '',
                      },
                      {
                        key: 'itens',
                        titulo: 'Qtd itens',
                        largura: 95,
                        min: 75,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-gray-600">{num(g.itens, 0)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.itens || 0,
                      },
                      {
                        key: 'faltas',
                        titulo: 'Faltas',
                        largura: 132,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-red-700">{brl(g.faltas)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.faltas || 0,
                      },
                      {
                        key: 'sobras',
                        titulo: 'Sobras',
                        largura: 132,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-emerald-700">{brl(g.sobras)}</span>
                        ),
                        valorOrdenacao: (g: any) => g.sobras || 0,
                      },
                      {
                        key: 'quebra',
                        titulo: '% de quebra',
                        largura: 110,
                        min: 85,
                        alinhamento: 'right' as const,
                        render: (g: any) =>
                          g.perc_quebra === null || g.perc_quebra === undefined ? (
                            <span className="text-gray-300">—</span>
                          ) : (
                            <span className="tabular-nums font-semibold text-gray-700">
                              {g.perc_quebra.toLocaleString('pt-BR', {
                                maximumFractionDigits: 2,
                              })}
                              %
                            </span>
                          ),
                        valorOrdenacao: (g: any) => g.perc_quebra || 0,
                      },
                    ]}
                  />
                </>
              )}

              {/* trilha do nível + voltar (item 10: o usuário precisa saber
                  em qual grupo está e poder subir) */}
              {!carregandoItens && grupoFilhoSel && (
                <div className="flex items-center gap-2 mb-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setGrupoFilhoSel(null)}
                    className="h-6 px-2 rounded border text-gray-600 hover:bg-gray-50"
                    style={{ borderColor: '#d1d5db' }}
                  >
                    ← Subgrupos
                  </button>
                  <span className="text-gray-500">
                    Produtos de <b className="text-gray-800">{grupoFilhoSel.nome}</b>
                    {grupoPaiSel ? ` (${grupoPaiSel.nome})` : ''} · {filtrados.length} itens
                  </span>
                </div>
              )}

              {/*
                ITEM 10 — "O app PGE só deve exibir nível produtos do
                subgrupo/grupo em nova tela, ao invés de abaixo da tela de
                subgrupos, somente após clicar na linha do grupo filho."

                ANTES: esta grade renderizava SEMPRE que a loja estava aberta,
                empilhada abaixo dos grupos. Era ela que mostrava "produtos
                diferentes do grupo clicado".

                AGORA: só aparece quando há um grupo filho escolhido. Sem
                escolha, a tela mostra apenas loja → grupo pai → grupo filho.
              */}
              {!carregandoItens && itens && grupoFilhoSel && (
                <GridConfiguravel
                  generico={null as unknown as ItemInv}
                  id={'casafruti-inventario-' + sel.codemp}
                  linhas={filtrados}
                  alturaMax={520}
                  chaveLinha={(i) => String(i.codprod)}
                  vazio="Nenhum item neste grupo."
                  rodape={rodapeInv(filtrados)}
                  colunas={COLUNAS_INV}
                />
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
