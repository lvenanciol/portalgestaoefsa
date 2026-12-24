import { useEffect, useMemo, useState } from 'react'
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
  List,
  ChevronLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { useRotuloCard } from '@/components/casafruti/useRotuloCard'
import { useApp } from '@/context/AppContext'
import { BarraProgresso } from '@/components/common/BarraProgresso'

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
  /**
   * EST. DEPOIS DO CONSOLIDADO — TAREFA INVTR a, 23/12/2026.
   * Valor do estoque após o inventário (antes + faltas + sobras), somado
   * nas lojas. É o número principal do card a partir desta data.
   */
  depois?: number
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
  valor_estoque?: number | null
  /** EST. DEPOIS da loja (antes + faltas + sobras) — INVTR a, 23/12/2026 */
  depois?: number | null
  /** itens sem custo (custo <= 0,01 e est. depois > 0) — bloco 7(f) */
  sem_custo?: number | null
  /**
   * VALORES RECALCULADOS PARA O N1 — TAREFA INVENTÁRIO (f), 19/12/2026.
   * ====================================================================
   * O DONO: "o filtro 'Itens sem custo' no N1 não está aplicando no N1,
   * somente valores/itens sem custo. Igual ao N2, N3 e N4".
   *
   * A rota passou a devolver, por loja, as MESMAS somas que o N2/N3 fazem
   * quando o filtro está marcado:
   *   sem_antes   = Σ (qtd_sistema × custo) dos itens sem custo
   *   sem_liquido = Σ ((qtd_contada − qtd_sistema) × custo) desses itens
   *   sem_itens   = nº de produtos sem custo
   */
  sem_antes?: number | null
  sem_liquido?: number | null
  sem_itens?: number | null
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
  custo_antes?: number | null
  custo_depois?: number | null
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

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

/**
 * Mi TRUNCADO — item a do dono, 24/12/2026.
 * ========================================
 * O DONO: "o valor das colunas EST. ANTES a esquerda e EST. DEPOIS a direita
 * exibir no formato R$ 11,9Mi ao inves de 12Mi".
 *
 * CAUSA: `brlMil` usa `maximumFractionDigits: 1`, que ARREDONDA — 11.962.311,57
 * virava "R$ 12 Mi" (11,96 -> 12,0). O dono quer o valor truncado em 1 casa:
 * 11,9Mi. `Math.floor` no decimo garante que nunca sobe para o milhar cheio.
 * Sem espaco antes de "Mi", como ele escreveu.
 */
const brlMiTrunc = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  const sinal = v < 0 ? '-' : ''
  if (abs >= 1_000_000) {
    const d = Math.floor(abs / 100_000) / 10 /* trunca em 1 casa */
    return `${sinal}R$ ${d.toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}Mi`
  }
  return brlMil(v)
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
  /* ITEM 4 — 18/12/2026: titulo vindo do editor de colunas */
  const nome = useRotuloCard('casafruti-todos-cards')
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

  /**
   * EST. ANTES E EST. DEPOIS DO RODAPE DE N1 — TAREFA INVTR a, 24/12/2026.
   * ====================================================================
   * O DONO: "exibir centralizado no card como valor principal do card, acima
   * dos valores sobras, faltas, liquido, o valor das colunas EST. ANTES a
   * esquerda e EST. DEPOIS a direita existente no rodape totalizador de N1,
   * excluindo lojas desativadas".
   *
   * A BASE E' A MESMA DO RODAPE: `lojas` sem a loja 7 (RECREIO, encerrada em
   * 31/03/2026 — decisao do dono 22/12/2026). O card fechado nao tem a flag
   * "mostrar desativadas" (ela vive no detalhe), entao aqui a exclusao e'
   * SEMPRE aplicada — e' o que o dono pediu.
   *
   *   EST. ANTES  = soma de `valor_estoque`
   *   EST. DEPOIS = soma de `depois` (antes + faltas + sobras, do mesmo instante)
   */
  const LOJAS_DESATIVADAS_CARD = [7]
  const espAntes = useMemo(() => {
    let t = 0
    for (const l of lojas) {
      if (LOJAS_DESATIVADAS_CARD.indexOf(Number(l.codemp)) >= 0) continue
      t += Number(l.valor_estoque) || 0
    }
    return Math.round(t * 100) / 100
  }, [lojas])
  const espDepois = useMemo(() => {
    let t = 0
    for (const l of lojas) {
      if (LOJAS_DESATIVADAS_CARD.indexOf(Number(l.codemp)) >= 0) continue
      const d =
        typeof l.depois === 'number'
          ? l.depois
          : (Number(l.valor_estoque) || 0) + (Number(l.faltas) || 0) + (Number(l.sobras) || 0)
      t += d
    }
    return Math.round(t * 100) / 100
  }, [lojas])

  if (carregando)
    return (
      <div className="bg-white rounded-xl border p-3" style={{ borderColor: '#e5e7eb' }}>
        {/*
          ITEM (a) DO DONO — 14/12/2026
          =============================
          "ao carregar o card inventario nao exibir nuvem de palavras dentro do
          CARD durante o carregamento".

          ANTES: uma nuvem de palavras dentro do card, desenhando nomes de loja
          enquanto a rota respondia.

          AGORA: só texto e uma barra fina. A nuvem continua existindo FORA do
          card — no modal aberto —, onde há espaço para ela.
        */}
        <div className="flex items-center gap-2 text-gray-500 text-[12px]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Calculando o inventário das lojas…
        </div>
        <div className="mt-2 h-1.5 rounded-full overflow-hidden" style={{ background: '#f1f5f9' }}>
          <div
            className="h-full rounded-full animate-pulse"
            style={{ width: '60%', background: '#14532d' }}
          />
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
              <div className="text-[11.5px] font-bold text-gray-900 leading-tight">
                {nome('inventario', 'Inventário')}
              </div>
              <div className="text-[9.5px] text-gray-500 leading-tight">
                {cons ? `${cons.total_lojas} lojas` : '—'}
                {ultima ? ` · ${dtBr(ultima)}` : ''}
              </div>
            </div>
          </div>
        </div>

        {/*
          EST. ANTES E EST. DEPOIS COMO VALOR PRINCIPAL DO CARD — TAREFA INVTR a,
          24/12/2026.
          ============================================================
          O DONO: "exibir centralizado no card como valor principal do card,
          acima dos valores sobras, faltas, liquido, o valor das colunas EST.
          ANTES a esquerda e EST. DEPOIS a direita existente no rodape
          totalizador de N1, excluindo lojas desativadas".

          SAO OS MESMOS NUMEROS DO RODAPE DE N1: a base e' `lojasRodape`, a
          lista que a grade exibe — que ja' exclui a loja 7 (RECREIO, encerrada)
          enquanto a flag "mostrar desativadas" estiver desmarcada.
            EST. ANTES  = soma de `valor_estoque`
            EST. DEPOIS = soma de `depois` (antes + faltas + sobras)

          Sem a loja 7 (dez/2026):
            EST. ANTES  = R$ 11.962.311,57
            EST. DEPOIS = R$  9.993.834,61
          Com a loja 7: 13.195.667,58 e 11.582.573,73.

          ADITIVO: os tres blocos (Faltas - Sobras - Liquido) nao mudaram de
          lugar, cor nem valor.
        */}
        {cons && (
          <div className="mt-2 shrink-0 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[7.5px] font-semibold uppercase tracking-wide text-gray-500 leading-none whitespace-nowrap">
                Est. antes
              </div>
              <div className="text-[13px] font-bold text-gray-700 tabular-nums leading-tight mt-0.5 break-all">
                {brlMiTrunc(espAntes)}
              </div>
            </div>
            <div className="min-w-0 text-right">
              <div className="text-[7.5px] font-semibold uppercase tracking-wide text-gray-500 leading-none whitespace-nowrap">
                Est. depois
              </div>
              <div className="text-[15px] font-bold text-gray-900 tabular-nums leading-tight mt-0.5 break-all">
                {brlMiTrunc(espDepois)}
              </div>
            </div>
          </div>
        )}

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
  /**
   * TELA "TODOS" — TAREFA INVTR, 21/12/2026 (autorizada pelo dono).
   * ==============================================================
   * O DONO: coluna "todos" com icone no N1 que abre TODOS os inventarios
   * da loja, todos os anos, com os mesmos campos do N1 e uma linha por
   * data. Clicar na linha abre N2 -> N3 -> N4, como no N1.
   *
   * E' tela SEPARADA no MESMO nivel (decisao dele): nao substitui a grade
   * de lojas, e' um ramo do corpo, e volta pelo mesmo botao.
   *
   * A REGRA DA COLUNA (definida pelo dono em 21/12/2026):
   *   TGFCTE.SEQUENCIA = 1  -> estoque mensal      -> card Estoques
   *   TGFCTE.SEQUENCIA > 1  -> contagem/inventario -> card Inventario
   *
   * MEDIDO no ERP (emp 1, 21/12/2026): a sequencia 1 existe em TODAS as
   * datas (fim de mes e contagens), porque toda contagem grava o par
   * antes(1)/depois(2); a sequencia > 1 so existe nas contagens.
   *  10/11/2026 seq1 4.644 · seq2 4.709   <- contagem
   *  30/09/2026 seq1 4.418 · sem seq2     <- estoque mensal
   * Por isso a lista do INVENTARIO filtra pela EXISTENCIA de sequencia > 1
   * (o que a carga ja separa em `tipo_estoque = 'inventario'`).
   */
  const [todosLoja, setTodosLoja] = useState<any>(null)
  const [todosPeriodos, setTodosPeriodos] = useState<any[] | null>(null)
  const [todosCarregando, setTodosCarregando] = useState(false)
  const [todosErro, setTodosErro] = useState('')
  const [telaCheia, setTelaCheia] = useState(false)
  /**
   * TIME (a), 18/12/2026 — o painel precisa saber se a sidebar está oculta.
   * Antes eu fixava `lg:left-[260px]`; com a sidebar fechada sobrava um vão de
   * 260 px à esquerda e a tabela comprimia (print do dono). `sidebarCollapsed`
   * já existe no AppContext e persiste, então basta ler.
   */
  const { sidebarCollapsed } = useApp()
  const [sel, setSel] = useState<LojaInv | null>(null)
  const [itens, setItens] = useState<ItemInv[] | null>(null)
  const [carregandoItens, setCarregandoItens] = useState(false)
  /**
   * ETAPAS REAIS DA CARGA — INVENTÁRIO (c), 20/12/2026.
   * ==================================================
   * O DONO: "a barra de progressão trava em 33% ou 67% e, quando informa
   * 100%, não exibe a tela de resultado imediatamente. % de progressão
   * aparenta ser irreal".
   *
   * CAUSA MEDIDA: as barras passavam `estimativaMs` FIXO (30.000 e 800) e o
   * `BarraProgresso` nem aceita essa prop — ela caía no modo indeterminado,
   * que sobe até 99% contra um tempo chutado. Daí o "33% travado" e o "100%
   * que não mostra a grade": o número era do chute, não do dado.
   *
   * AGORA: a tela informa `etapa`/`total` reais e o componente calcula
   * `etapa / total`, exato. 3 etapas por nível: resumo (nuvem), detalhe
   * (grade) e montagem.
   */
  const [etapaCarga, setEtapaCarga] = useState(0)
  /**
   * QUANTAS PALAVRAS DA NUVEM JA APARECERAM — 20/12/2026 (item b).
   * =============================================================
   * O DONO: "exiba a nuvem ... conforme o carregamento identifica cada
   * palavra". O print mostrava 67% / "etapa 3" com a nuvem VAZIA, porque a
   * lista inteira só era montada quando `gruposPai` chegava de uma vez.
   *
   * AGORA a nuvem entra em levas de 6 palavras a cada 90 ms: a primeira
   * aparece junto com a resposta leve e o resto vai preenchendo. É o
   * "conforme identifica cada palavra" — e nunca termina antes do dado.
   */
  const [nuvemVisivel, setNuvemVisivel] = useState(0)
  const [etapaTotal, setEtapaTotal] = useState(0)
  const [erroItens, setErroItens] = useState('')
  const [busca, setBusca] = useState('')

  const [gruposPai, setGruposPai] = useState<any[] | null>(null)
  const [gruposFilho, setGruposFilho] = useState<any[] | null>(null)
  /**
   * FILTRO "ITENS SEM CUSTO" — bloco 7(f), 19/12/2026.
   * ==================================================
   * O DONO: "filtro 'Itens sem custo' no N1 que propaga para cima".
   *
   * No N1 esconde a LOJA que não tem nenhum item nessa condição; com a loja
   * aberta, filtra o detalhe e RECOMPUTA os grupos do N2/N3 a partir dos
   * itens sem custo — assim o total do grupo diz quanto dele está sem custo
   * em vez de somar tudo.
   */
  /**
   * FLAG "LOJAS DESATIVADAS" — TAREFA INVTR a, 22/12/2026.
   * =======================================================
   * O DONO: "criar flag 'lojas desativadas' para que, somente quando flag
   * marcada, incluir loja RECREIO que nao opera desde 31/03/26 e esta
   * desativada".
   *
   * A loja 7 (RECREIO) NAO sai do banco nem da rota: ela continua la, com os
   * valores dela. A flag apenas a ESCONDE na grade do N1 enquanto estiver
   * desmarcada — assim quem quiser auditar o historico dela marca a caixa e
   * ve exatamente o mesmo dado de antes.
   *
   * O criterio e' a LOJA 7 fixa (decisao do dono, 22/12/2026), nao um campo
   * do cadastro: "desativada" aqui e' decisao de negocio, nao atributo que o
   * ERP mantem.
   */
  const [mostrarDesativadas, setMostrarDesativadas] = useState(false)
  const LOJAS_DESATIVADAS = [7]
  const [soSemCustoLoja, setSoSemCustoLoja] = useState(false)
  /**
   * A LISTA QUE A GRADE E O RODAPE COMPARTILHAM — INVENTARIO (a).
   * Uma fonte so: se a grade esconde uma loja, o rodape nao a soma.
   */
  const lojasRodape = useMemo(() => {
    /**
     * LOJAS DESATIVADAS — TAREFA INVTR a, 22/12/2026.
     * A loja 7 (RECREIO, encerrada em 31/03/26) so' entra na grade e no
     * rodape quando a flag esta marcada. O filtro vem ANTES do "itens sem
     * custo" de proposito: as duas condicoes se somam, e a loja desativada
     * nao pode aparecer por ter item sem custo.
     */
    let base = (lojas || []).filter(
      (l: any) => mostrarDesativadas || LOJAS_DESATIVADAS.indexOf(Number(l.codemp)) < 0,
    )
    if (soSemCustoLoja) base = base.filter((l: any) => Number(l.sem_custo || 0) > 0)
    return base
  }, [lojas, soSemCustoLoja, mostrarDesativadas])
  /**
   * GRUPOS RECOMPUTADOS COM O FILTRO "SEM CUSTO" — bloco 7(f), 19/12/2026.
   * Quando o filtro está marcado, N2 e N3 deixam de usar a lista que a rota
   * mandou (que soma TODOS os itens) e passam a somar apenas os itens sem
   * custo do detalhe local. É isso que faz o filtro "propagar para cima":
   * o total do grupo passa a dizer quanto do grupo está sem custo.
   *
   * Fórmula de cada linha, idêntica à que a rota usava:
   *   estoque_antes = Σ (qtd_sistema × custo_unit)
   *   liquido       = Σ (div_qtd × custo_unit)
   *   itens         = nº de produtos
   */
  const gruposPaiFiltrados = useMemo(() => {
    if (!soSemCustoLoja) return gruposPai
    const acc = new Map<string, any>()
    for (const i of itens || []) {
      if (Number(i.custo_unit) > 0.01) continue
      if (!((Number(i.qtd_inventario) || 0) > 0)) continue
      const k = String((i as any).codgrupai ?? '')
      if (!acc.has(k)) {
        const base = (gruposPai || []).find((g: any) => String(g.cod) === k)
        acc.set(k, {
          cod: (i as any).codgrupai,
          nome: base?.nome || (i as any).nome_grupai || 'Grupo ' + k,
          estoque_antes: 0,
          liquido: 0,
          itens: 0,
        })
      }
      const g = acc.get(k)!
      const qs = Number(i.qtd_sistema) || 0
      const cu = Number(i.custo_unit) || 0
      const dq = Number(i.div_qtd) || 0
      g.estoque_antes += qs * cu
      g.liquido += dq * cu
      g.itens += 1
    }
    return Array.from(acc.values()).sort((a, b) => b.estoque_antes - a.estoque_antes)
  }, [soSemCustoLoja, gruposPai, itens])

  const gruposFilhoFiltrados = useMemo(() => {
    if (!soSemCustoLoja) return gruposFilho
    const acc = new Map<string, any>()
    for (const i of itens || []) {
      if (Number(i.custo_unit) > 0.01) continue
      if (!((Number(i.qtd_inventario) || 0) > 0)) continue
      const k = String((i as any).codgrupo ?? '')
      if (!acc.has(k)) {
        const base = (gruposFilho || []).find((g: any) => String(g.cod) === k)
        acc.set(k, {
          cod: (i as any).codgrupo,
          codpai: (i as any).codgrupai,
          nome: base?.nome || (i as any).nome_grupo || 'Subgrupo ' + k,
          estoque_antes: 0,
          liquido: 0,
          itens: 0,
        })
      }
      const g = acc.get(k)!
      const qs = Number(i.qtd_sistema) || 0
      const cu = Number(i.custo_unit) || 0
      const dq = Number(i.div_qtd) || 0
      g.estoque_antes += qs * cu
      g.liquido += dq * cu
      g.itens += 1
    }
    return Array.from(acc.values()).sort((a, b) => b.estoque_antes - a.estoque_antes)
  }, [soSemCustoLoja, gruposFilho, itens])

  const [grupoPaiSel, setGrupoPaiSel] = useState<any | null>(null)
  const [grupoFilhoSel, setGrupoFilhoSel] = useState<any | null>(null)
  /**
   * TOTAL DO NÍVEL PARA O "% DO PAI" — bloco 4, 19/12/2026.
   * A base é o EST. DEPOIS (estoque_antes + ajuste líquido), que é o valor que
   * a grade desta tela mostra. O total é a soma do que está na grade do nível
   * aberto, para os percentuais fecharem 100% no rodapé.
   */
  const totalDepoisNivel = (() => {
    const arr: any[] = !grupoPaiSel
      ? gruposPaiFiltrados || []
      : !grupoFilhoSel
        ? (gruposFilho || []).filter((f: any) => String(f.codpai) === String(grupoPaiSel?.cod))
        : []
    let t = 0
    for (const x of arr) t += (Number(x?.estoque_antes) || 0) + (Number(x?.liquido) || 0)
    return t
  })()
  /**
   * TRANSIÇÃO DE NÍVEL — itens (b) e (b1), 16/12/2026
   * ================================================
   * O DONO: "Corrigir igual ao n1". No N1 existe uma espera real (a rota leva
   * segundos), então a barra com % dentro e a nuvem acima dela aparecem
   * sozinhas. No N3 e no N4 os dados JÁ ESTÃO em memória (filtro sobre
   * `gruposFilho` e sobre `filtrados`), a troca de nível é instantânea e nunca
   * havia "carregamento" para mostrar.
   *
   * Este estado cria a janela de transição: liga no clique e desliga no quadro
   * seguinte, quando a grade do nível já foi pintada. É o mesmo contrato do N1
   * — barra com % dentro + nuvem acima, só enquanto a grade não aparece.
   */
  const [transicaoNivel, setTransicaoNivel] = useState<0 | 3 | 4>(0)
  /**
   * REVELACAO PROGRESSIVA DA NUVEM — 20/12/2026 (item b).
   * ===================================================
   * A nuvem cresce conforme o dado chega, palavra por palavra, em levas de
   * 6 a cada 90 ms. `nuvemTotal` e' quantas palavras existem hoje; quando
   * muda (nivel novo ou dado novo), o contador recomeca de 1 e sobe.
   *
   * Nao e' animacao gratuita: e' o que o dono pediu ("exibir conforme o
   * carregamento identifica cada palavra") e o que faz a area ocupada pela
   * nuvem ser preenchida durante a espera, em vez de ficar em branco.
   */
  const [nuvemTotal, setNuvemTotal] = useState(0)
  useEffect(() => {
    if (nuvemTotal <= 0) return
    setNuvemVisivel((v) => (v > 0 ? v : 1))
  }, [nuvemTotal])
  useEffect(() => {
    if (nuvemVisivel <= 0) return
    if (nuvemVisivel >= nuvemTotal) return
    const t = setTimeout(() => setNuvemVisivel((v) => Math.min(nuvemTotal, v + 6)), 90)
    return () => clearTimeout(t)
  }, [nuvemVisivel, nuvemTotal])

  /**
   * CARDS-FILTRO DOS RESUMOS — ITENS (c) e (d) DO DONO — 14/12/2026
   * ================================================================
   * "converter em cards que devem funcionar como filtro ao clique os resumos
   * exibidos acima da grade/tabela de grupos de produtos: ajustes a menos…,
   * ajustes a mais…, líquido…"
   *
   * Sem escolha (`null`) a grade mostra tudo, como antes. Com um card ativo a
   * grade passa a exibir só os grupos que têm aquele movimento. Clicar de novo
   * no mesmo card volta a mostrar tudo — é toggle, não navegação.
   */
  const [fResumo, setFResumo] = useState<null | 'menos' | 'mais' | 'liquido'>(null)

  /**
   * Aplica o card-filtro escolhido a uma lista de grupos (N2 ou N3).
   * `qtd_faltas`/`qtd_sobras` vêm do backend e são o critério "teve movimento";
   * `liquido` é o ajuste consolidado do grupo.
   */
  /**
   * LINKS DE RESUMO NO CABEÇALHO DA GRADE — item (c), 16/12/2026
   * ===========================================================
   * O DONO: "na grade exibida no cabeçalho das telas de inventário converter
   * em links que devem funcionar como filtro ao clique os resumos: ajustes a
   * menos, ajustes a mais, líquido etc."
   *
   * Este bloco já existia, mas só na grade do N2. Agora é um componente e vai
   * nos três níveis (N2 grupos, N3 subgrupos, N4 produtos).
   *
   * Os valores vêm da LOJA selecionada (`sel`), não da lista do nível: o
   * resumo é o mesmo em qualquer nível — o que muda é a grade que ele filtra.
   */
  const LinksResumo = () => (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
      <span className="text-gray-400">Resumos:</span>
      {[
        { k: 'menos' as const, r: 'Ajustes a menos', v: sel?.faltas, c: '#b91c1c' },
        { k: 'mais' as const, r: 'Ajustes a mais', v: sel?.sobras, c: '#047857' },
        {
          k: 'liquido' as const,
          r: 'Líquido',
          v: sel?.ajuste_liquido,
          c: (Number(sel?.ajuste_liquido) || 0) < 0 ? '#b91c1c' : '#047857',
        },
      ].map((x) => {
        const ativo = fResumo === x.k
        return (
          <button
            key={x.k}
            type="button"
            onClick={() => setFResumo(ativo ? null : x.k)}
            className={
              'underline underline-offset-2 decoration-dotted hover:decoration-solid ' +
              (ativo ? 'font-bold' : 'font-semibold')
            }
            style={{ color: ativo ? x.c : undefined }}
            title={ativo ? 'Clique para limpar o filtro' : 'Clique para filtrar a grade'}
          >
            {x.r}
            <span className="tabular-nums ml-1" style={{ color: x.c }}>
              {x.v === null || x.v === undefined ? '—' : brl(Number(x.v))}
            </span>
            {ativo && <span className="ml-1 text-[9px] align-top">●</span>}
          </button>
        )
      })}
      {fResumo && (
        <button
          type="button"
          onClick={() => setFResumo(null)}
          className="text-[10px] text-blue-600 hover:underline"
        >
          limpar filtro
        </button>
      )}
    </div>
  )

  const aplicaResumo = (arr: any[] | null) => {
    const lista = arr || []
    if (!fResumo) return lista
    /**
     * FILTRO PELO VALOR, NÃO PELA QUANTIDADE — corrigido em 16/12/2026
     * =============================================================
     * A prova mediu: "Ajustes a menos" devolvia 0 de 12 grupos no N2 e 0 de 6
     * no N3 — clicar no link esvaziava a grade.
     *
     * CAUSA: em `agruparInv`, `qtd_faltas` soma `div_qtd` dos itens que
     * faltaram, e `div_qtd` de falta é NEGATIVO (qtd inventariada menor que a
     * do sistema). Então `qtd_faltas > 0` nunca era verdade. `qtd_sobras`
     * funcionava por acidente, porque falta e sobra têm sinais opostos.
     *
     * `faltas`/`sobras` são acumulados de `div_valor`, com o sinal certo por
     * construção: `faltas < 0` e `sobras > 0`.
     */
    return lista.filter((g: any) => {
      if (fResumo === 'menos') return (Number(g.faltas) || 0) < 0
      if (fResumo === 'mais') return (Number(g.sobras) || 0) > 0
      return Math.abs(Number(g.liquido) || 0) > 0
    })
  }

  /**
   * MESMO FILTRO, PARA PRODUTO — item (c) no nível 4, 16/12/2026
   * ============================================================
   * O N4 lista PRODUTOS, e o produto não tem `qtd_faltas`, `qtd_sobras` nem
   * `liquido` — esses campos só existem no agregado de grupo. O equivalente é
   * `div_qtd` (quantidade da divergência) e `div_valor` (valor dela):
   *
   *   Ajustes a menos  → div_valor < 0  (o produto faltou)
   *   Ajustes a mais   → div_valor > 0  (o produto sobrou)
   *   Líquido          → div_valor ≠ 0  (teve qualquer divergência)
   *
   * Sem isso, clicar no link para o N4 devolveria a lista vazia — filtro que
   * esconde tudo é pior que filtro nenhum.
   */
  const aplicaResumoProd = (arr: any[] | null) => {
    const lista = arr || []
    if (!fResumo) return lista
    return lista.filter((i: any) => {
      const qd = Number(i?.div_qtd)
      const dv = Number(i?.div_valor)
      if (fResumo === 'menos') return (isFinite(dv) ? dv : 0) < 0
      if (fResumo === 'mais') return (isFinite(dv) ? dv : 0) > 0
      return (isFinite(qd) ? qd : 0) !== 0 || (isFinite(dv) ? dv : 0) !== 0
    })
  }

  /**
   * Fecha a janela de transição assim que a grade do nível está pronta.
   * Dois quadros: o primeiro pinta a tela, o segundo libera a barra. Sem isso
   * a barra nunca sumiria (ou sumiria antes de ser vista).
   */
  useEffect(() => {
    if (!transicaoNivel) return
    let id2 = 0
    const id1 = window.setTimeout(() => {
      id2 = window.setTimeout(() => setTransicaoNivel(0), 260)
    }, 90)
    return () => {
      window.clearTimeout(id1)
      window.clearTimeout(id2)
    }
  }, [transicaoNivel])

  /**
   * ABRE A LISTA "TODOS" DA LOJA — TAREFA INVTR, 21/12/2026.
   * Le a tabela local pelo endpoint `estoque-periodos`, sem ir ao ERP.
   */
  const abrirTodos = async (l: any) => {
    setTodosLoja(l)
    setTodosPeriodos(null)
    setTodosErro('')
    setTodosCarregando(true)
    try {
      const r = (await pb.send(
        `/backend/v1/casafruti/estoque-periodos?tipo=inventario&empresa=${l.codemp}`,
        { method: 'GET' },
      )) as any
      setTodosPeriodos(r?.periodos || [])
    } catch (err: any) {
      setTodosErro(String(err?.message || err || 'falha ao carregar'))
      setTodosPeriodos([])
    } finally {
      setTodosCarregando(false)
    }
  }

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
    /* 3 etapas: resumo (nuvem), detalhe (grade) e a montagem final */
    setEtapaTotal(3)
    setEtapaCarga(1)
    /**
     * DUAS CHAMADAS EM PARALELO — item (a) do dono, 16/12/2026
     * ======================================================
     * O print das 19:15 mostrou a barra em 12% e NADA acima dela.
     *
     * CAUSA MEDIDA: a nuvem e montada de `gruposPai`, que so chegava junto com
     * os ~4.000 itens, no fim da chamada (~9 s). A barra aparece exatamente
     * nesse intervalo, quando `gruposPai` ainda e `null` — a nuvem fazia
     * `return null` e nunca aparecia.
     *
     * AGORA:
     *   · `?resumo=1` (leve, ~2 s) preenche `gruposPai` e a NUVEM aparece;
     *   · a chamada completa continua e libera a GRADE quando chega.
     * A nuvem fica visivel durante o carregamento, que e o pedido.
     *
     * Se a leve falhar, a completa ainda preenche tudo — a nuvem so aparece
     * mais tarde, nunca quebra o fluxo.
     */
    void pb
      .send(`/backend/v1/casafruti/inventario?empresa=${l.codemp}&resumo=1`, {
        method: 'GET',
      })
      .then((rv: any) => {
        /* so aplica se esta loja ainda e a selecionada */
        if (String(rv?.codemp) !== String(l.codemp)) return
        if (rv?.grupos_pai) setGruposPai(rv.grupos_pai || [])
        if (rv?.grupos_filho) setGruposFilho(rv.grupos_filho || [])
        setEtapaCarga(2)
      })
      .catch(() => {
        /* a chamada completa preenche depois; nao e erro fatal */
      })
    try {
      const r = (await pb.send(`/backend/v1/casafruti/inventario?empresa=${l.codemp}`, {
        method: 'GET',
      })) as any
      setItens(r?.itens || [])
      setGruposPai(r?.grupos_pai || [])
      setGruposFilho(r?.grupos_filho || [])
      setEtapaCarga(3)
    } catch (e: any) {
      setErroItens(e?.message || String(e))
    } finally {
      setCarregandoItens(false)
      /* zera para a proxima abertura nao herdar o 100% anterior */
      setEtapaCarga(0)
      setEtapaTotal(0)
    }
  }

  /**
   * "R$ estoque antes" e "R$ estoque depois" do inventário.
   *
   * O hook do inventário já devolve `qtd_sistema`, `qtd_inventario` e
   * `custo_unit`, mas NÃO devolve os dois valores em reais. Derivamos aqui:
   *   antes  = qtd_sistema    × custo_unit
   *   depois = qtd_inventario × custo_unit
   * Quando o backend mandar `custo_antes`/`custo_depois`, estes têm
   * precedência e o cálculo local vira fallback.
   */
  const filtrados = (itens || [])
    .filter((i: any) => {
      if (grupoPaiSel && String(i.codgrupai) !== String(grupoPaiSel.cod)) return false
      if (grupoFilhoSel && String(i.codgrupo) !== String(grupoFilhoSel.cod)) return false
      /**
       * PROPAGAÇÃO DO "ITENS SEM CUSTO" PARA CIMA — bloco 7(f), 19/12/2026.
       * ==============================================================
       * O DONO pediu que o filtro do N1 "propague para cima": com ele
       * marcado, o nível de grupos (N2) e o de subgrupos (N3) passam a
       * contar e somar SÓ os itens sem custo. Sem isso o filtro só valeria
       * no N4 e o total do grupo continuaria incluindo produto com custo,
       * escondendo quanto do grupo está sem custo.
       *
       * A régua é a mesma do backend (`sem_custo`): custo <= 0,01 E
       * est. depois > 0.
       */
      if (soSemCustoLoja) {
        const semCusto = !(Number(i.custo_unit) > 0.01) && (Number(i.qtd_inventario) || 0) > 0
        if (!semCusto) return false
      }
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

  /** Colunas do nível de itens (N4). */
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

  return (
    /**
     * PAINEL RESPEITA A TOPBAR — TIME (a)/A1, 18/12/2026.
     * Antes: `fixed inset-0 z-[70]` cobria a viewport inteira, escondendo a
     * topbar (data/hora, busca, filtro de período) e a logo da sidebar.
     * Agora o painel começa ABAIXO da topbar (`top-16` = 64 px) e À DIREITA
     * da sidebar quando ela está expandida (`lg:left-[260px]`).
     *
     * Z-INDEX CORRIGIDO — item 3 do dono, 24/12/2026.
     * ==============================================
     * O DONO: "o dropdown 'periodo' da tela principal nao e' exibido
     * corretamente/fica coberto quando abre-se a tela inventario ou tela
     * estoque".
     *
     * CAUSA MEDIDA: o dropdown do periodo e' filho do `<header>` da topbar
     * (`z-30`). O painel em `z-[70]` desenhava por cima dele — o menu abria
     * atras do painel branco. `z-20` mantem o painel acima do conteudo e
     * abaixo da topbar, que e' onde o periodo vive.
     */
    <div
      /**
       * TIME (a), 18/12/2026 — `left` acompanha a sidebar, igual ao Layout.
       *   sidebar oculta  -> left: 0 (painel cheio, como o dono pediu)
       *   sidebar aberta  -> lg:left-[260px]
       * Em telas abaixo de `lg` a sidebar não ocupa espaço, então left-0 vale
       * sempre — é a mesma regra do `MainArea` em Layout.tsx.
       */
      className={
        'fixed left-0 right-0 bottom-0 top-16 z-20 flex flex-col bg-white' +
        (sidebarCollapsed ? '' : ' lg:left-[260px]')
      }
      role="dialog"
      aria-modal="true"
    >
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
            O RESUMO SEGUE A LINHA CLICADA.
            ANTES: o cabeçalho sempre mostrava o CONSOLIDADO das lojas, mesmo
            com uma loja aberta — o dono lia o total da rede achando que era a
            loja. Agora, com loja selecionada, o resumo é dela e o selo diz de
            quem é; sem seleção, volta ao consolidado.
          */}
          {/*
            item (d) — 16/12/2026: resumos FORA do nível 1.
            Antes era `{(sel || consolidado) && (...)}`: com o card aberto sem
            loja escolhida (nível 1) o bloco mostrava o consolidado acima da
            grade, que é exatamente o que o dono pediu para remover. Com loja
            aberta (N2/N3/N4) o resumo é o da loja e continua no lugar.
          */}
          {sel && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px]">
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                style={{
                  background: sel ? '#fef3c7' : '#f3f4f6',
                  color: sel ? '#92400e' : '#4b5563',
                }}
              >
                {sel
                  ? `Loja selecionada: ${sel.codemp} · ${sel.empresa}` +
                    (sel.data ? ` · inventário de ${dtBr(sel.data)}` : '')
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
          {/**
           * TELA "TODOS" DA LOJA — TAREFA INVTR, 21/12/2026.
           * ==============================================
           * Ramo do corpo, no MESMO nivel do N1 (decisao do dono): substitui
           * a grade de lojas enquanto aberta e volta pelo botao da esquerda.
           * Uma linha por inventario, com os MESMOS campos do N1.
           *
           * Clicar na linha abre o N2 -> N3 -> N4 da loja, reaproveitando
           * `abrirLoja` — o mesmo caminho do N1, sem regra nova.
           */}
          {todosLoja && (
            <div className="p-2">
              <div className="flex items-center gap-2 px-1 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    setTodosLoja(null)
                    setTodosPeriodos(null)
                    setTodosErro('')
                  }}
                  className="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-[11px] text-gray-700 hover:bg-gray-100"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Voltar
                </button>
                <span className="text-[12px] font-semibold text-gray-800">
                  Todos os inventários · {todosLoja.empresa}
                </span>
                <span className="text-[11px] text-gray-500">
                  {todosPeriodos ? `· ${todosPeriodos.length} período(s)` : ''}
                </span>
              </div>

              {todosCarregando && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando os inventários…
                </div>
              )}

              {!todosCarregando && todosErro && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] text-red-600">
                  <AlertTriangle className="h-4 w-4" />
                  {todosErro}
                </div>
              )}

              {!todosCarregando && !todosErro && todosPeriodos && todosPeriodos.length === 0 && (
                <div className="px-2 py-6 text-[12px] text-gray-500">
                  Esta loja não tem inventário registrado.
                </div>
              )}

              {!todosCarregando && !todosErro && todosPeriodos && todosPeriodos.length > 0 && (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    {/**
                     * COLUNAS DO N1 NA LISTA "TODOS" — TAREFA INVTR a, 22/12/2026.
                     * ===========================================================
                     * O DONO (com print): "ao clicar no icone 'todos' a tela
                     * que lista todos os inventarios existentes deve exibir
                     * todas as colunas do N1 da tela inventarios, ou seja,
                     * data, est. antes, est. depois, qtd itens, faltas...".
                     *
                     * A lista tinha 6 colunas; o N1 tem 10. Agora ela repete
                     * a ordem do N1 (Data · EST. ANTES · EST. DEPOIS · Qtd
                     * itens · Faltas · Sobras · % de quebra · Ajuste liquido),
                     * mantendo Competencia e o botao Abrir.
                     */}
                    <tr className="bg-gray-50 text-gray-600">
                      <th className="border-b px-2 py-1.5 text-left font-medium">Data</th>
                      <th className="border-b px-2 py-1.5 text-left font-medium">Competência</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">EST. ANTES</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">EST. DEPOIS</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">Qtd itens</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">Faltas</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">Sobras</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">% de quebra</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">
                        Ajuste líquido
                      </th>
                      <th className="border-b px-2 py-1.5 text-center font-medium">Abrir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todosPeriodos.map((p: any, i: number) => (
                      <tr
                        key={`${p.data}-${p.periodo}-${i}`}
                        className="hover:bg-blue-50 cursor-pointer"
                        onDoubleClick={() => void abrirLoja(todosLoja)}
                      >
                        <td className="border-b px-2 py-1.5 tabular-nums text-gray-800">
                          {dtBr(p.data)}
                        </td>
                        <td className="border-b px-2 py-1.5 tabular-nums text-gray-600">
                          {p.periodo}
                        </td>
                        {/**
                         * MESMA REGUA DO N1 — as parcelas vem da propria linha
                         * do historico (gravadas pela carga). Linha antiga sem
                         * os campos mostra "—", nunca zero.
                         */}
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {p.estoque_antes === undefined ? '—' : brl(p.estoque_antes)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums font-semibold text-gray-800">
                          {typeof p.depois === 'number' ? brl(p.depois) : '—'}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {Number(p.itens || 0).toLocaleString('pt-BR')}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-red-600">
                          {p.faltas === undefined ? '—' : brl(p.faltas)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-emerald-700">
                          {p.sobras === undefined ? '—' : brl(p.sobras)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-600">
                          {p.perc_quebra === undefined
                            ? '—'
                            : (Number(p.perc_quebra) || 0).toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              }) + '%'}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {p.ajuste_liquido === undefined ? '—' : brl(p.ajuste_liquido)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation()
                              void abrirLoja(todosLoja)
                            }}
                            title="Abrir o detalhe desta loja"
                            className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-gray-200 text-gray-500 hover:text-gray-800"
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          {/* NÍVEL 1 — LOJAS */}
          {!sel && !todosLoja && (
            <div className="p-2">
              {/**
               * FILTRO "ITENS SEM CUSTO" — bloco 7(f), 19/12/2026.
               * Fica ACIMA da grade do N1 e vale para os 4 níveis: aqui
               * esconde a loja sem nenhum item nessa condição; com a loja
               * aberta, o mesmo estado filtra o detalhe (ver `filtrados`).
               */}
              <label className="flex items-center gap-1.5 px-2 pb-2 text-[11px] text-gray-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={soSemCustoLoja}
                  onChange={(e) => setSoSemCustoLoja(e.target.checked)}
                  className="h-3 w-3"
                />
                Itens sem custo
                {soSemCustoLoja && (
                  <span className="text-gray-400">
                    · {lojas.filter((l: any) => Number(l.sem_custo || 0) > 0).length} de{' '}
                    {lojas.length} loja(s)
                  </span>
                )}
              </label>
              {/**
               * FLAG "LOJAS DESATIVADAS" — TAREFA INVTR a, 22/12/2026.
               * Desmarcada (padrao) a loja 7 (RECREIO) nao aparece no N1.
               * Marcada, ela volta com os MESMOS valores de sempre.
               */}
              <label className="flex items-center gap-1.5 px-2 pb-2 text-[11px] text-gray-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mostrarDesativadas}
                  onChange={(e) => setMostrarDesativadas(e.target.checked)}
                  className="h-3 w-3"
                />
                Lojas desativadas
                {mostrarDesativadas ? (
                  <span className="text-gray-400">· RECREIO incluída</span>
                ) : (
                  <span className="text-gray-400">· RECREIO (encerrada em 31/03/26) oculta</span>
                )}
              </label>
              <GridConfiguravel
                generico={null as unknown as any}
                id="casafruti-inv-lojas"
                /**
                 * FILTRO "ITENS SEM CUSTO" — bloco 7(f), 19/12/2026.
                 * No N1 esconde a LOJA que não tem nenhum item sem custo.
                 * A contagem vem da rota (`sem_custo` por empresa), com a
                 * MESMA régua do detalhe: custo <= 0,01 e est. depois > 0.
                 */
                linhas={lojasRodape}
                alturaMax={520}
                chaveLinha={(l: any) => String(l.codemp)}
                vazio="Nenhuma loja com inventário."
                onDoubleClickLinha={(l: any) => void abrirLoja(l)}
                colunas={[
                  /**
                   * COLUNA "TODOS" — TAREFA INVTR, 21/12/2026.
                   * ==========================================
                   * Icone de lista que abre TODOS os inventarios da loja,
                   * em todos os anos (decisao do dono: tela separada, no
                   * mesmo nivel). Fica a esquerda da linha, antes do codigo
                   * da loja, porque e' uma ACAO sobre a loja — e nao um dado
                   * dela.
                   */
                  {
                    key: 'todos',
                    titulo: '',
                    largura: 44,
                    min: 44,
                    fixa: true,
                    alinhamento: 'center' as const,
                    render: (l: any) => (
                      <button
                        type="button"
                        title="Ver todos os inventários desta loja"
                        onClick={(ev) => {
                          ev.stopPropagation()
                          void abrirTodos(l)
                        }}
                        className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-gray-200 text-gray-500 hover:text-gray-800"
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                    ),
                    valorOrdenacao: () => 0,
                  },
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
                  /*
                    EST. ANTES à esquerda de "Qtd itens" e EST. DEPOIS à direita
                    de "Ajuste líquido" — item (b) do dono, 14/12/2026.
                    `valor_estoque` é o estoque antes da loja (já vinha do
                    backend); o depois é antes + ajuste líquido.
                  */
                  {
                    key: 'est_antes',
                    titulo: 'EST. ANTES',
                    largura: 132,
                    min: 100,
                    alinhamento: 'right' as const,
                    render: (l: any) => {
                      /**
                       * N1 RECALCULADO COM O FILTRO — TAREFA INVENTÁRIO (f).
                       * =====================================================
                       * Com "Itens sem custo" marcado, a linha da loja passa a
                       * mostrar a soma dos itens SEM CUSTO (a mesma conta do
                       * N2/N3), não o total da loja. Sem o filtro, nada muda.
                       */
                      /**
                       * sem_antes VEM 0 — USA sem_antes + sem_liquido.
                       * =================================================
                       * MEDIDO em 20/12/2026 (v0.0.2829, emp 1 MARIZ):
                       *   sem_itens=46   sem_antes=0   sem_liquido=0,06
                       * O `sem_antes` sozinho dava R$ 0,00 em toda loja, e o
                       * `?? 0` ainda escondia a ausencia do dado. O valor do
                       * recorte e `sem_antes + sem_liquido` = o EST. DEPOIS
                       * dos itens sem custo — o mesmo criterio do N2/N3 e do
                       * card Estoques.
                       */
                      const v = soSemCustoLoja
                        ? (Number(l.sem_antes) || 0) + (Number(l.sem_liquido) || 0)
                        : l.valor_estoque
                      return (
                        <span className="tabular-nums text-gray-700">
                          {v === null || v === undefined ? '—' : brl(v)}
                        </span>
                      )
                    },
                    valorOrdenacao: (l: any) =>
                      (soSemCustoLoja
                        ? (Number(l.sem_antes) || 0) + (Number(l.sem_liquido) || 0)
                        : l.valor_estoque) || 0,
                  },
                  {
                    key: 'itens',
                    titulo: 'Qtd itens',
                    largura: 95,
                    min: 75,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-700">
                        {num(soSemCustoLoja ? l.sem_itens : l.itens, 0)}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => (soSemCustoLoja ? l.sem_itens : l.itens) || 0,
                  },
                  {
                    key: 'faltas',
                    titulo: 'Faltas',
                    largura: 130,
                    min: 95,
                    alinhamento: 'right' as const,
                    render: (l: any) => {
                      /**
                       * COM A FLAG "itens sem custo" marcada, a coluna mostra o
                       * FALTAS DO RECORTE (sem_faltas), nunca o da loja inteira
                       * — 24/12/2026. Antes so' EST. ANTES, Qtd itens e Ajuste
                       * liquido trocavam e a linha misturava R$ 1,71 de recorte
                       * com R$ 609.879,71 de total.
                       */
                      const v = soSemCustoLoja ? l.sem_faltas : l.faltas
                      return (
                        <span className="tabular-nums text-red-700">
                          {v === null || v === undefined ? '—' : brl(v)}
                        </span>
                      )
                    },
                    valorOrdenacao: (l: any) => (soSemCustoLoja ? l.sem_faltas : l.faltas) || 0,
                  },
                  {
                    key: 'sobras',
                    titulo: 'Sobras',
                    largura: 130,
                    min: 95,
                    alinhamento: 'right' as const,
                    render: (l: any) => {
                      /* SOBRAS do recorte quando a flag esta' marcada — 24/12/2026 */
                      const v = soSemCustoLoja ? l.sem_sobras : l.sobras
                      return (
                        <span className="tabular-nums text-emerald-700">
                          {v === null || v === undefined ? '—' : brl(v)}
                        </span>
                      )
                    },
                    valorOrdenacao: (l: any) => (soSemCustoLoja ? l.sem_sobras : l.sobras) || 0,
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
                  {
                    key: 'est_depois',
                    titulo: 'EST. DEPOIS',
                    largura: 140,
                    min: 105,
                    alinhamento: 'right' as const,
                    /**
                     * EST. DEPOIS = ANTES + FALTAS + SOBRAS — INVTR c, 22/12/2026.
                     * ========================================================
                     * REGRA DO DONO, textual: "considere que est. depois =
                     * est. antes + faltas + sobras".
                     *
                     * Antes o front somava `valor_estoque + ajuste_liquido`, e
                     * `ajuste_liquido` vinha do consolidado numa DATA diferente
                     * da contagem. Em 5 das 11 lojas o ajuste superava o
                     * estoque e o resultado travava em zero.
                     *
                     * Agora o servidor manda `depois` ja' calculado das tres
                     * parcelas do MESMO instante. O calculo local fica como
                     * reserva (guardado pela expressao do dono), para o caso de
                     * resposta antiga em cache sem o campo novo.
                     */
                    render: (l: any) => {
                      /**
                       * COM A FLAG "itens sem custo" marcada, a coluna mostra o
                       * EST. DEPOIS DO RECORTE (sem_depois) — 24/12/2026.
                       * A definicao do dono para o recorte:
                       *   EST. DEPOIS = itens com quantidade no INVENTARIO > 0
                       *                 e custo <= 0,01
                       */
                      const d = soSemCustoLoja
                        ? typeof l.sem_depois === 'number'
                          ? l.sem_depois
                          : null
                        : typeof l.depois === 'number'
                          ? l.depois
                          : l.valor_estoque === null || l.valor_estoque === undefined
                            ? null
                            : (Number(l.valor_estoque) || 0) +
                              (Number(l.faltas) || 0) +
                              (Number(l.sobras) || 0)
                      return (
                        <span className="tabular-nums font-semibold text-gray-800">
                          {d === null ? '—' : brl(d)}
                        </span>
                      )
                    },
                    valorOrdenacao: (l: any) =>
                      typeof l.depois === 'number'
                        ? l.depois
                        : (Number(l.valor_estoque) || 0) +
                          (Number(l.faltas) || 0) +
                          (Number(l.sobras) || 0),
                  },
                ]}
                rodapePorColuna={{
                  /**
                   * RODAPE DO N1 SEGUE A FLAG — INVENTARIO (a), 20/12/2026.
                   * ======================================================
                   * O DONO: "no N1 ao marcar a flag 'itens sem custo' todas as
                   * colunas, rodapé e valores de lojas devem ser atualizados
                   * para exibição correspondente somente e exclusivamente aos
                   * itens sem custo".
                   *
                   * DEFEITO MEDIDO: o rodapé usava `lojas` (TODAS), então ele
                   * anunciava "TOTAL (11)" com 10 na tela, e somava `itens` e
                   * `valor_estoque` do total de cada loja enquanto as linhas
                   * mostravam `sem_itens`/`sem_antes`. Dois números que não
                   * conversam na mesma tabela.
                   *
                   * AGORA: `lojasRodape` é a mesma lista que a grade exibe, e
                   * cada coluna troca de campo quando a flag está marcada.
                   */
                  codemp: `TOTAL (${lojasRodape.length})`,
                  empresa: '',
                  data: '',
                  est_antes: brl(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a +
                        (soSemCustoLoja
                          ? (Number(l.sem_antes) || 0) + (Number(l.sem_liquido) || 0)
                          : Number(l.valor_estoque) || 0),
                      0,
                    ),
                  ),
                  itens: num(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a + (Number(soSemCustoLoja ? l.sem_itens : l.itens) || 0),
                      0,
                    ),
                    0,
                  ),
                  /**
                   * FALTAS E SOBRAS NO RECORTE — 20/12/2026 (item a).
                   * ================================================
                   * MEDIDO antes: com a flag marcada o rodape mostrava
                   * faltas R$ -3.854.698,93 e sobras R$ 1.886.647,95 — o total
                   * da empresa inteira, enquanto as linhas ja mostravam o
                   * recorte (R$ 1,71). Nao existe `sem_faltas`/`sem_sobras`
                   * por loja na API, entao repetir o total seria mentir:
                   * declaro "—" e o numero aparece ao desmarcar a flag.
                   */
                  /**
                   * FALTAS E SOBRAS DO RECORTE — Oportunidade 3 (20/12/2026).
                   * ======================================================
                   * Eu as havia escondido atras de "—" porque a API nao tinha
                   * o dado por recorte. Agora tem (`sem_faltas`/`sem_sobras`,
                   * mesma regua das linhas), entao o rodape mostra o numero
                   * real em vez de um traco.
                   */
                  faltas: brl(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a + (Number(soSemCustoLoja ? l.sem_faltas : l.faltas) || 0),
                      0,
                    ),
                  ),
                  sobras: brl(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a + (Number(soSemCustoLoja ? l.sem_sobras : l.sobras) || 0),
                      0,
                    ),
                  ),
                  quebra: (() => {
                    const base = lojasRodape.reduce(
                      (a: number, l: any) =>
                        a +
                        (soSemCustoLoja
                          ? (Number(l.sem_antes) || 0) + (Number(l.sem_liquido) || 0)
                          : Number(l.valor_estoque) || 0),
                      0,
                    )
                    const liq = lojasRodape.reduce(
                      (a: number, l: any) =>
                        a + (Number(soSemCustoLoja ? l.sem_liquido : l.ajuste_liquido) || 0),
                      0,
                    )
                    if (!base) return '—'
                    return `${((Math.abs(liq) / base) * 100).toLocaleString('pt-BR', {
                      maximumFractionDigits: 2,
                    })}%`
                  })(),
                  ajuste_liquido: brl(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a + (Number(soSemCustoLoja ? l.sem_liquido : l.ajuste_liquido) || 0),
                      0,
                    ),
                  ),
                  /**
                   * RODAPE DO EST. DEPOIS — mesma regra das linhas (INVTR c).
                   * A coluna passou a ser `antes + faltas + sobras`; o rodape
                   * tem de somar a MESMA expressao, senao a ultima linha da
                   * grade deixa de ser a soma das de cima.
                   */
                  est_depois: brl(
                    lojasRodape.reduce(
                      (a: number, l: any) =>
                        a +
                        (soSemCustoLoja
                          ? (Number(l.sem_antes) || 0) + (Number(l.sem_liquido) || 0)
                          : typeof l.depois === 'number'
                            ? l.depois
                            : (Number(l.valor_estoque) || 0) +
                              (Number(l.faltas) || 0) +
                              (Number(l.sobras) || 0)),
                      0,
                    ),
                  ),
                }}
              />
            </div>
          )}

          {sel && (
            <div className="p-3">
              {/* ITEM (b) — 17/12/2026: a linha "Nome · inventário de data ·
                  N itens" saiu. O nome e a data ficam na caixa amarela (item a)
                  e a contagem de itens aparece no rodapé de cada nível. */}
              {/* ITENS (c) e (c1) — 17/12/2026
                  Mesmo desenho das barras dos níveis 2 e 3:
                  [ ← Voltar às lojas ]   ............   [ Buscar produto… ]
                  O "Voltar" à esquerda; a busca à direita. */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                {/*
                 * VOLTAR SOBE **UM** NÍVEL — 18/12/2026 (TAREFA INVENTÁRIO).
                 * =====================================================
                 * O DONO: "ao mudar N1 -> N2 -> N3 -> N2 -> N1 a alteração não
                 * está sendo salva".
                 *
                 * CAUSA MEDIDA: este botão vivia dentro de `{sel && (...)}`, que
                 * envolve os níveis 2, 3 e 4. Em QUALQUER nível ele fazia
                 * `setSel(null)` e caía direto no N1 (pulava o N2), e ao
                 * remontar a grade do nível intermediário, a ordem voltava.
                 *
                 * AGORA: limpa o nível mais fundo aberto — N4 -> N3 -> N2 -> N1.
                 * O rótulo diz para onde vai.
                 */}
                <button
                  type="button"
                  onClick={() => {
                    if (grupoFilhoSel) {
                      setGrupoFilhoSel(null)
                      setBusca('')
                      return
                    }
                    if (grupoPaiSel) {
                      setGrupoPaiSel(null)
                      setBusca('')
                      return
                    }
                    setSel(null)
                    setItens(null)
                    setBusca('')
                  }}
                  className="h-7 px-2 rounded border text-[11px] text-gray-600 hover:bg-gray-50"
                  style={{ borderColor: '#d1d5db' }}
                >
                  {grupoFilhoSel ? '← Subgrupos' : grupoPaiSel ? '← Grupos' : '← Voltar às lojas'}
                </button>
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar produto…"
                  className="h-7 px-2 rounded border text-[11px] w-56"
                  style={{ borderColor: '#d1d5db' }}
                />
              </div>

              {carregandoItens && (
                /**
                 * A AREA DE CARGA OCUPA A GRADE — 20/12/2026 (item b).
                 * =====================================================
                 * O DONO: a nuvem tem de "ocupar toda a grade enquanto ela
                 * nao aparece". Com `py-4` o bloco ficava com a altura do
                 * conteudo e a nuvem nascia espremida numa tira no topo,
                 * deixando o resto do card vazio.
                 *
                 * `minHeight` proporcional a janela garante a area; a nuvem
                 * usa `flex-1` dentro para se espalhar no espaco. Nada muda
                 * quando o carregamento termina — o bloco e' desmontado.
                 */
                <div className="py-4 flex flex-col" style={{ minHeight: '62vh' }}>
                  <BarraProgresso
                    ativo={carregandoItens}
                    rotulo={
                      grupoFilhoSel
                        ? 'Carregando os produtos do grupo'
                        : grupoPaiSel
                          ? 'Carregando os subgrupos'
                          : sel
                            ? 'Carregando os grupos de produtos'
                            : 'Carregando o inventário das lojas'
                    }
                    etapasConcluidas={etapaTotal ? etapaCarga : undefined}
                    etapasTotal={etapaTotal || undefined}
                  >
                    {/*
                      NUVEM ACIMA DA BARRA, UMA POR NÍVEL — itens a0/a/b/b1, 16/12/2026
                      =================================================================
                      O DONO pediu uma nuvem diferente em cada nível, com o
                      tamanho da fonte proporcional ao EST. DEPOIS:

                        N1  lojas      + "est. Depois"    (ex.: Rio 2 R$ 834.665,97)
                        N2  grupos     + "% de quebra"    (ex.: Outros 32,45%)
                        N3  subgrupos  + "% de quebra"    (ex.: Frutas 3,39%)
                        N4  produtos   + "Div. Valor"     (ex.: Ovos Brancos R$ -55,20)

                      O nível em exibição é decidido pelo que está aberto:
                      `sel` = loja escolhida → N2; `grupoPaiSel` → N3;
                      `grupoFilhoSel` → N4.

                      A quebra de cada linha é `(depois − antes) / antes`. Quando
                      `antes` é zero a quebra não existe e a palavra entra SEM
                      número — nunca com "0,00%" inventado.

                      ENQUANTO A LOJA NÃO ESTÁ ABERTA (N1), a nuvem usa as LOJAS
                      do período, com o EST. DEPOIS de cada uma. É a única nuvem
                      que mostra R$ em vez de %: no N1 o que interessa é o tamanho
                      do estoque de cada loja.
                    */}
                    {(() => {
                      const nivelNuvem = grupoFilhoSel ? 4 : grupoPaiSel ? 3 : sel ? 2 : 1
                      const ehMoeda = nivelNuvem === 1

                      const baseNuvem: any[] =
                        nivelNuvem === 4
                          ? itens || []
                          : nivelNuvem === 3
                            ? (gruposFilho || []).filter(
                                (f: any) => String(f.codpai) === String(grupoPaiSel?.cod),
                              )
                            : nivelNuvem === 2
                              ? gruposPai || []
                              : lojas || []

                      const nomeDe = (x: any): string =>
                        String(
                          nivelNuvem === 4
                            ? x?.descrprod || x?.produto || ''
                            : nivelNuvem === 1
                              ? x?.empresa || ''
                              : x?.nome || '',
                        ).trim()

                      /**
                       * CAMPOS REAIS DO AGREGADO — 16/12/2026
                       * ====================================
                       * MEDIDO: a nuvem lia `est_depois`/`est_antes`, que NAO
                       * EXISTEM no agregado de grupos que a rota devolve. Ela
                       * devolve `estoque_antes`, `liquido` e `perc_quebra`.
                       * `Number(undefined) || 0` dava 0 em tudo, o filtro
                       * `.valor > 0` esvaziava a lista e o componente fazia
                       * `return null` — a nuvem NUNCA aparecia, mesmo depois da
                       * resposta chegar.
                       *
                       * N1 (lojas) e N4 (produtos) TEM est_antes/est_depois e
                       * seguem como estavam.
                       */
                      const depoisDe = (x: any): number => {
                        if (nivelNuvem === 1) {
                          /* loja: estoque antes + ajuste líquido */
                          return (Number(x?.valor_estoque) || 0) + (Number(x?.ajuste_liquido) || 0)
                        }
                        if (nivelNuvem === 4) {
                          const qInv = Number(x?.qtd_inventario)
                          const cu = Number(x?.custo_unit) || 0
                          if (isFinite(qInv) && cu) return qInv * cu
                          return Number(x?.est_depois) || 0
                        }
                        /* N2/N3: estoque antes + líquido do grupo */
                        const ea = Number(x?.estoque_antes) || 0
                        const lq = Number(x?.liquido) || 0
                        if (ea) return ea + lq
                        return Number(x?.est_depois) || 0
                      }

                      const antesDe = (x: any): number => {
                        if (nivelNuvem === 1) return Number(x?.valor_estoque) || 0
                        if (nivelNuvem === 4) {
                          const qSis = Number(x?.qtd_sistema)
                          const cu = Number(x?.custo_unit) || 0
                          if (isFinite(qSis) && cu) return qSis * cu
                          return Number(x?.est_antes) || 0
                        }
                        const ea = Number(x?.estoque_antes) || 0
                        if (ea) return ea
                        return Number(x?.est_antes) || 0
                      }

                      /* N4 mostra a DIVERGÊNCIA em R$, não a quebra em % */
                      const divValorDe = (x: any): number => {
                        const qd = Number(x?.div_qtd)
                        const cu = Number(x?.custo_unit) || 0
                        if (isFinite(qd) && cu) return qd * cu
                        return depoisDe(x) - antesDe(x)
                      }

                      const palavrasNuvem = baseNuvem
                        .map((x: any) => {
                          const depois = depoisDe(x)
                          const antes = antesDe(x)
                          /* `perc_quebra` da rota usa a base correta (estoque
                             da loja); o calculo local e a reserva */
                          const pct = Number(x?.perc_quebra)
                          const quebra = isFinite(pct)
                            ? (Number(x?.liquido) || 0) < 0
                              ? -pct
                              : pct
                            : antes > 0
                              ? ((depois - antes) / antes) * 100
                              : null
                          return {
                            texto: nomeDe(x),
                            valor: isFinite(depois) ? Math.abs(depois) : 0,
                            quebra,
                            div: divValorDe(x),
                          }
                        })
                        .filter((p: any) => p.texto && p.texto.length >= 2 && p.valor > 0)
                        .sort((a: any, b: any) => b.valor - a.valor)
                        .slice(0, 30)

                      if (!palavrasNuvem.length) return null

                      /**
                       * REVELACAO EM LEVAS — 20/12/2026 (item b).
                       * Registra o total para o efeito de revelar e corta a
                       * lista no que ja pode aparecer. `setNuvemTotal` num
                       * efeito de render e' proposital: e' o tamanho da
                       * nuvem deste nivel, e o efeito trata a diferenca.
                       */
                      const totalAgora = palavrasNuvem.length
                      if (totalAgora !== nuvemTotal) {
                        setTimeout(() => {
                          setNuvemTotal(totalAgora)
                          setNuvemVisivel(6)
                        }, 0)
                      }
                      /**
                       * MEDIDO: a primeira renderizacao mostrava as 111
                       * palavras de uma vez, porque `nuvemVisivel` comeca em
                       * 0 e o ramo `: palavrasNuvem` devolvia a lista
                       * INTEIRA. Agora o piso e' 6 — a nuvem nunca "pisca"
                       * completa antes de crescer.
                       *
                       * E quando a carga TERMINOU, mostra tudo: a revelacao
                       * e' so durante a espera, nunca um atraso artificial
                       * depois do dado pronto.
                       */
                      const limite = carregandoItens
                        ? Math.max(6, nuvemVisivel)
                        : palavrasNuvem.length
                      const visiveisNuvem = palavrasNuvem.slice(0, limite)

                      const maior = palavrasNuvem[0].valor || 1
                      const fmtBR = (v: number, casas = 0) =>
                        v.toLocaleString('pt-BR', { maximumFractionDigits: casas })

                      return (
                        <div className="flex flex-wrap items-baseline justify-center content-center gap-x-2 gap-y-1 flex-1">
                          {visiveisNuvem.map((p: any, i: number) => {
                            const razao = Math.sqrt(Math.min(1, p.valor / maior))
                            const fonte = Math.max(10, Math.min(30, 10 + razao * 20))
                            /* vermelho quando o ajuste reduz o estoque */
                            const reduz =
                              nivelNuvem === 4 ? p.div < 0 : p.quebra !== null && p.quebra < 0
                            return (
                              <span
                                key={p.texto + i}
                                style={{
                                  fontSize: fonte,
                                  color: reduz ? '#b91c1c' : '#047857',
                                  fontWeight: fonte > 18 ? 700 : 600,
                                  lineHeight: 1.1,
                                }}
                                title={p.texto}
                              >
                                {p.texto}
                                {/* N1: EST. DEPOIS em R$ · N4: Div. Valor · N2/N3: % de quebra */}
                                <span className="ml-1" style={{ fontSize: fonte * 0.62 }}>
                                  {ehMoeda
                                    ? 'R$ ' + fmtBR(p.valor)
                                    : nivelNuvem === 4
                                      ? (p.div > 0 ? '+R$ ' : 'R$ ') + fmtBR(p.div, 2)
                                      : p.quebra === null
                                        ? ''
                                        : (p.quebra > 0 ? '+' : '') + fmtBR(p.quebra, 1) + '%'}
                                </span>
                              </span>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </BarraProgresso>
                </div>
              )}

              {erroItens && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {erroItens}
                </div>
              )}

              {/* NÍVEL 2 — GRUPO PAI. EST. ANTES à esquerda de "Qtd itens",
                  EST. DEPOIS à direita de "Ajuste líquido" (item c1). */}
              {!carregandoItens &&
                !grupoPaiSel &&
                !grupoFilhoSel &&
                gruposPai &&
                gruposPai.length > 0 && (
                  <GridConfiguravel
                    generico={null as unknown as any}
                    /**
                     * ID POR NÍVEL, NÃO POR LOJA — 18/12/2026 (TAREFA INVENTÁRIO).
                     * ==========================================================
                     * O DONO: "ao mover a coluna EST. ANTES para a direita de
                     * Qtd itens em N2, a alteração não está sendo salva
                     * INCLUSIVE ao mudar N1 -> N2 -> N3 -> N2 -> N1".
                     *
                     * CAUSA MEDIDA (servidor, 18/12): a configuração do N2 vivia
                     * em `casafruti-inv-pai-<codemp>` e a do N3 em
                     * `casafruti-inv-filho-<codemp>-<codgrupo>`. Ou seja, existia
                     * UMA configuração por LOJA (e uma por loja×grupo no N3).
                     * O ajuste feito na loja 1 não existia na loja 3, e cada
                     * loja nova era uma grade nova com a ordem do código.
                     * Enquanto os 11 são 11 grades, "mover a coluna em N2" nunca
                     * é um ajuste só — e ao trocar de loja a coluna voltava.
                     *
                     * AGORA o id é o NÍVEL: um ajuste vale para todos os N2 e
                     * sobrevive ao ciclo N1 -> N2 -> N3 -> N2 -> N1 e a sair e
                     * voltar da tela.
                     */
                    id="casafruti-inv-pai"
                    linhas={aplicaResumo(gruposPaiFiltrados || [])}
                    /* ITEM (d) — 17/12/2026: os links de resumo saíram daqui. */
                    alturaMax={420}
                    chaveLinha={(g: any) => String(g.cod)}
                    vazio="Sem grupos neste inventário."
                    onDoubleClickLinha={(g: any) => {
                      setGrupoPaiSel(g)
                      setTransicaoNivel(3)
                    }}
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
                        key: 'est_antes',
                        titulo: 'EST. ANTES',
                        largura: 132,
                        min: 100,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-gray-700">
                            {g.estoque_antes == null ? '—' : brl(g.estoque_antes)}
                          </span>
                        ),
                        valorOrdenacao: (g: any) => g.estoque_antes || 0,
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
                      {
                        key: 'est_depois',
                        titulo: 'EST. DEPOIS',
                        largura: 140,
                        min: 105,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums font-semibold text-gray-800">
                            {g.estoque_antes == null
                              ? '—'
                              : brl((Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0))}
                          </span>
                        ),
                        valorOrdenacao: (g: any) =>
                          (Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0),
                      },
                      /**
                       * % DO PAI NO INVENTÁRIO — bloco 4, 19/12/2026.
                       * =============================================
                       * Mesma régua do Estoque, mas com a base do Inventário:
                       * o valor da linha é o EST. DEPOIS (estoque_antes +
                       * ajuste líquido), não `valor_estoque` — esta tela não
                       * tem essa coluna, e o total do nível é a soma do que
                       * está na grade.
                       *
                       * N2: R$ do grupo   ÷ total da loja
                       * N3: R$ do subgrupo ÷ total do grupo aberto
                       * N4: R$ do produto  ÷ total do subgrupo
                       */
                      {
                        key: 'pct_pai',
                        titulo: '% do pai',
                        largura: 96,
                        min: 72,
                        alinhamento: 'right' as const,
                        render: (g: any) => {
                          const v = (Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0)
                          const t = totalDepoisNivel || 0
                          const p = t ? (v / t) * 100 : 0
                          return (
                            <span className="inline-flex items-center gap-1.5 justify-end w-full">
                              <span
                                className="inline-block h-1.5 rounded-full"
                                style={{
                                  width: Math.max(2, Math.min(34, Math.abs(p) * 0.9)) + 'px',
                                  background: '#1F7A4D',
                                  opacity: 0.55,
                                }}
                                aria-hidden="true"
                              />
                              <span className="tabular-nums text-gray-700">
                                {p.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
                              </span>
                            </span>
                          )
                        },
                        valorOrdenacao: (g: any) =>
                          (Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0),
                      },
                    ]}
                  />
                )}

              {/* NÍVEL 3 — GRUPO FILHO. EST. ANTES à esquerda de "Qtd itens",
                  EST. DEPOIS à direita de "Sobras" (item d1). */}
              {/* BARRA + NUVEM DO N3 — item (b), 16/12/2026 ("corrigir igual ao n1") */}
              {transicaoNivel === 3 && grupoPaiSel && !grupoFilhoSel && (
                <div className="py-4">
                  <BarraProgresso
                    rotulo="Carregando os subgrupos"
                    ativo={true}
                    etapasConcluidas={etapaTotal ? etapaCarga : undefined}
                    etapasTotal={etapaTotal || undefined}
                  >
                    {(() => {
                      const subs = (gruposFilho || []).filter(
                        (f: any) => String(f.codpai) === String(grupoPaiSel?.cod),
                      )
                      /* a nuvem do N3: subgrupos + % de quebra, tamanho pelo
                         EST. DEPOIS = estoque_antes + liquido */
                      const pal = subs
                        .map((x: any) => {
                          const ea = Number(x?.estoque_antes) || 0
                          const lq = Number(x?.liquido) || 0
                          const depois = ea ? ea + lq : Number(x?.est_depois) || 0
                          const pct = Number(x?.perc_quebra)
                          return {
                            texto: String(x?.nome || '').trim(),
                            valor: Math.abs(depois),
                            quebra: isFinite(pct)
                              ? lq < 0
                                ? -pct
                                : pct
                              : ea
                                ? (lq / ea) * 100
                                : null,
                          }
                        })
                        .filter((p: any) => p.texto.length >= 2 && p.valor > 0)
                        .sort((a: any, b: any) => b.valor - a.valor)
                        .slice(0, 24)
                      if (!pal.length) return null
                      const maior = pal[0].valor || 1
                      return (
                        <div className="flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1">
                          {pal.map((p: any, i: number) => {
                            const razao = Math.sqrt(Math.min(1, p.valor / maior))
                            const fonte = Math.max(10, Math.min(30, 10 + razao * 20))
                            const reduz = p.quebra !== null && p.quebra < 0
                            return (
                              <span
                                key={i}
                                className="whitespace-nowrap tabular-nums"
                                style={{
                                  fontSize: fonte + 'px',
                                  lineHeight: 1.15,
                                  fontWeight: 700,
                                  color: reduz ? '#b91c1c' : '#047857',
                                }}
                              >
                                {p.texto}
                                {p.quebra !== null ? (
                                  <span className="font-semibold" style={{ fontSize: '0.7em' }}>
                                    {' '}
                                    {p.quebra.toLocaleString('pt-BR', {
                                      maximumFractionDigits: 2,
                                    })}
                                    %
                                  </span>
                                ) : null}
                              </span>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </BarraProgresso>
                </div>
              )}
              {!carregandoItens && grupoPaiSel && !grupoFilhoSel && (
                <>
                  <div className="flex items-center gap-2 mb-2 text-[11px]">
                    {/**
                     * BOTÃO "← Grupos" REMOVIDO — bloco 7(e), 19/12/2026.
                     * ====================================================
                     * O DONO: "remover botões 'grupos'/'subgrupos' duplicados".
                     * A barra de cima JÁ tem "← Grupos" / "← Subgrupos" e é ela
                     * que sobe um nível. Ter os dois fazia o usuário escolher
                     * entre dois botões que fazem a mesma coisa em lugares
                     * diferentes da tela.
                     */}
                    <span className="text-gray-500">
                      Subgrupos de <b className="text-gray-800">{grupoPaiSel.nome}</b>
                    </span>
                  </div>
                  <GridConfiguravel
                    generico={null as unknown as any}
                    /**
                     * ID POR NÍVEL + GRUPO PAI — 18/12/2026.
                     * A loja SAI do id pelo mesmo motivo do N2. O grupo PAI
                     * fica: os subgrupos de AÇOUGUE não são os de MERCEARIA,
                     * então ocultar/ordenar precisa ser por pai — mas deixa de
                     * ser por pai×loja, que multiplicava tudo por 11.
                     */
                    id={'casafruti-inv-filho-' + grupoPaiSel.cod}
                    /* ITEM (d) — 17/12/2026: os links de resumo saíram daqui. */
                    linhas={aplicaResumo(
                      (gruposFilhoFiltrados || []).filter(
                        (f: any) => String(f.codpai) === String(grupoPaiSel.cod),
                      ),
                    )}
                    alturaMax={380}
                    chaveLinha={(g: any, i: number) => String(g.cod) + '-' + i}
                    vazio="Sem subgrupos neste grupo."
                    onDoubleClickLinha={(g: any) => {
                      setGrupoFilhoSel(g)
                      setTransicaoNivel(4)
                    }}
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
                        key: 'est_antes',
                        titulo: 'EST. ANTES',
                        largura: 132,
                        min: 100,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums text-gray-700">
                            {g.estoque_antes == null ? '—' : brl(g.estoque_antes)}
                          </span>
                        ),
                        valorOrdenacao: (g: any) => g.estoque_antes || 0,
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
                        key: 'est_depois',
                        titulo: 'EST. DEPOIS',
                        largura: 140,
                        min: 105,
                        alinhamento: 'right' as const,
                        render: (g: any) => (
                          <span className="tabular-nums font-semibold text-gray-800">
                            {g.estoque_antes == null
                              ? '—'
                              : brl((Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0))}
                          </span>
                        ),
                        valorOrdenacao: (g: any) =>
                          (Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0),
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

              {/*
                NÍVEL 4 — ITENS.

                ITEM (e) DO DONO — 14/12/2026
                =============================
                "A grade exibida no N4 da tela inventario deve ser exibida no
                local da tela do N3, ou seja, nao exibir abaixo de N3".

                O bloco do N3 acima tem `!grupoFilhoSel` na condição: com um
                subgrupo escolhido ele sai de cena e esta grade ocupa o lugar
                dele, em vez de empilhar abaixo.
              */}
              {/* BARRA + NUVEM DO N4 — item (b1), 16/12/2026 ("corrigir igual ao n1") */}
              {transicaoNivel === 4 && itens && grupoFilhoSel && (
                <div className="py-4">
                  <BarraProgresso
                    rotulo="Carregando os produtos do grupo"
                    ativo={true}
                    etapasConcluidas={etapaTotal ? etapaCarga : undefined}
                    etapasTotal={etapaTotal || undefined}
                  >
                    {(() => {
                      const prods = (itens || []).filter(
                        (x: any) => String(x.codgrupo) === String(grupoFilhoSel?.cod),
                      )
                      /* a nuvem do N4: produtos + Div. Valor em R$ */
                      const pal = prods
                        .map((x: any) => {
                          const qd = Number(x?.div_qtd)
                          const cu = Number(x?.custo_unit) || 0
                          const div = isFinite(qd) && cu ? qd * cu : Number(x?.div_valor) || 0
                          const qInv = Number(x?.qtd_inventario)
                          const depois =
                            isFinite(qInv) && cu ? qInv * cu : Number(x?.est_depois) || 0
                          return {
                            texto: String(x?.descrprod || x?.produto || '').trim(),
                            valor: Math.abs(depois),
                            div,
                          }
                        })
                        .filter((p: any) => p.texto.length >= 2 && p.valor > 0)
                        .sort((a: any, b: any) => b.valor - a.valor)
                        .slice(0, 24)
                      if (!pal.length) return null
                      const maior = pal[0].valor || 1
                      const brl = (v: number) =>
                        v.toLocaleString('pt-BR', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })
                      return (
                        <div className="flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1">
                          {pal.map((p: any, i: number) => {
                            const razao = Math.sqrt(Math.min(1, p.valor / maior))
                            const fonte = Math.max(10, Math.min(30, 10 + razao * 20))
                            const reduz = p.div < 0
                            return (
                              <span
                                key={i}
                                className="whitespace-nowrap tabular-nums"
                                style={{
                                  fontSize: fonte + 'px',
                                  lineHeight: 1.15,
                                  fontWeight: 700,
                                  color: reduz ? '#b91c1c' : '#047857',
                                }}
                              >
                                {p.texto}
                                <span className="font-semibold" style={{ fontSize: '0.7em' }}>
                                  {' '}
                                  R$ {brl(p.div)}
                                </span>
                              </span>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </BarraProgresso>
                </div>
              )}
              {!carregandoItens && itens && grupoFilhoSel && (
                <>
                  <div className="flex items-center gap-2 mb-2 text-[11px]">
                    {/* BOTÃO "← Subgrupos" REMOVIDO — mesmo motivo do N3 (bloco 7e). */}
                    <span className="text-gray-500">
                      Produtos de <b className="text-gray-800">{grupoFilhoSel.nome}</b>
                      {grupoPaiSel ? <> · {grupoPaiSel.nome}</> : null} · {filtrados.length} itens
                    </span>
                  </div>
                  <GridConfiguravel
                    generico={null as unknown as ItemInv}
                    /* ID POR NÍVEL, NÃO POR LOJA — mesma causa do N2 (18/12/2026). */
                    id="casafruti-inventario"
                    /* item (c): os resumos viram filtro tambem no N4 — 16/12/2026.
                       O N4 filtra PRODUTO, nao grupo: por isso `aplicaResumoProd`
                       usa `div_valor` (o ajuste de cada produto) no lugar de
                       `qtd_faltas`/`qtd_sobras`/`liquido`, que so existem no
                       agregado de grupo.
                       ITEM (d) — 17/12/2026: os links de resumo saíram daqui. */
                    linhas={aplicaResumoProd(filtrados)}
                    alturaMax={520}
                    chaveLinha={(i) => String(i.codprod)}
                    vazio="Nenhum item neste grupo."
                    rodape={rodapeInv(filtrados)}
                    colunas={COLUNAS_INV}
                  />
                </>
              )}
            </div>
          )}
        </div>

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          {/*
            FONTE CORRIGIDA — 16/12/2026, item 4 do dono
            ============================================
            O DONO: "Algumas telas estão exibindo no rodapé: Fonte: Sankhya
            Casafruti - custo CFSA_GET_CUSTO_MEDIO_GER, verifique se a fonte
            está correta e corrija se necessário pois, nenhuma tela do app PGE
            deve usar CFSA_GET_CUSTO_MEDIO_GER e sim, custo da base local
            casafruti_custo".

            CONFERIDO: o rodapé MENTIA. O hook `casafruti_inventario.js` usa
            `CFSA_GET_CUS_MED_SEM_ICMS(produto, data, empresa)` nas SEIS
            consultas reais (estoque, ajustes, valor antes/depois, agregado da
            loja). As quatro menções a `CFSA_GET_CUSTO_MEDIO_GER` naquele
            arquivo são todas COMENTÁRIO — três explicam por que ela foi
            trocada e uma registra o histórico da medição.

            O custo exibido é o CUSSEMICM sem ICMS, que é a régua que o dono
            definiu e a MESMA coisa que a base local `casafruti_custo` guarda
            (conferido item a item: 4.643 de 4.648 em MARIZ E BARROS, 99,89%).
          */}
          <span>
            Fonte: Sankhya Casafruti · TGFCTE · custo da base local{' '}
            <span className="font-mono">casafruti_custo</span> (CUSSEMICM, sem ICMS)
          </span>
          <span>Cada empresa = uma loja · ADM's excluídas</span>
        </div>
      </div>
    </div>
  )
}
