import { useEffect, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  CupSoda,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  ArrowLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { cn } from '@/lib/utils'

/**
 * CARDS "PERDAS" (CODTIPOPER 1111) e "CONSUMO" (1109) — CASAFRUTI
 *
 * Um card EXCLUSIVO para cada TOP: perda e consumo são saídas que não passam
 * por venda. Misturá-las com faturamento esconderia quanto a operação descarta
 * e quanto consome internamente — custos com dono e ação próprios.
 *
 * Fonte: TGFCAB + TGFITE + TGFCUS (Sankhya nativo, sem AD_*).
 * Valor = QTDNEG × custo médio, porque nesses TOPs não há margem.
 */

interface EmpPC {
  codemp: number
  empresa: string
  notas: number
  qtd: number
  valor: number
}

interface BlocoPC {
  empresas: EmpPC[]
  total_qtd: number
  total_valor: number
  total_notas: number
  total_valor_aa: number
  variacao_aa: number | null
  /** mês anterior — itens 8.1 / 9.1 (o card mostrava NFs no lugar do R$) */
  total_valor_ma?: number | null
  variacao_ma?: number | null
  total_qtd_ma?: number | null
}

interface ItemPC {
  codemp: number
  empresa: string
  codprod: number
  descrprod: string
  grupo: string
  qtd: number | null
  /** custo total = QTD × CUSSEMICM (era o VLRTOT da nota antes de 29/11) */
  valor: number | null
  custo_unit: number | null
  /** custo total, explícito — mesmo valor de `valor`, nome sem ambiguidade */
  custo_total?: number | null
  /** % CMV = custo ÷ R$ NF */
  cmv_pct?: number | null
  /** R$ da NOTA FISCAL (VLRTOT) — pode diferir do custo médio */
  nf_valor?: number | null
  nf_unit?: number | null
  /** true quando o produto não tem CUSSEMICM na base de custo */
  sem_custo?: boolean
  /** data da PRIMEIRA nota do produto no período (dd/mm/aaaa) */
  data_ini?: string
  /** data da ÚLTIMA nota do produto no período (dd/mm/aaaa) */
  data_fim?: string
  notas: number
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const num = (v?: number | null, dec = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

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

/**
 * BUSCA COMPARTILHADA
 *
 * Os dois cards pedem o MESMO endpoint. Sem compartilhar, a tela disparava
 * duas chamadas simultâneas e uma caía em "Something went wrong" (o navegador
 * desistia da segunda). Aqui a requisição é uma só, guardada por chave num
 * mapa de promises.
 */
const requisicoesPC = new Map<string, Promise<any>>()

function buscarPC(ano: number, mes: number): Promise<any> {
  const chave = String(ano) + '-' + String(mes)
  const existente = requisicoesPC.get(chave)
  if (existente) return existente
  const p = pb
    .send(`/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}`, { method: 'GET' })
    .catch((e: any) => {
      requisicoesPC.delete(chave)
      throw e
    })
  requisicoesPC.set(chave, p)
  return p
}

/**
 * CACHE DO DETALHE (por tipo) — 28/11/2026
 *
 * Guarda a resposta completa de `tipo=perda` e `tipo=consumo`. O detalhe é
 * pesado (~15-20 s no ERP) e o dono abre/fecha o card várias vezes para
 * comparar — sem cache ele paga o tempo inteiro em cada abertura.
 *
 * Guarda a PROMISE, não o resultado: se os dois cards pedirem ao mesmo tempo,
 * as duas chamadas compartilham a mesma requisição.
 */
const cacheDetalhePC = new Map<string, Promise<any>>()

/**
 * RETRY AUTOMÁTICO — 28/11/2026
 *
 * PROBLEMA MEDIDO (log do backend, produção):
 *
 *   GET /perdas-consumo?tipo=perda  → status 200, execTime 15.338 ms
 *   erro: "jsontext: write error: write tcp ...: broken pipe"
 *
 * O backend responde 200, mas o **proxy corta a conexão antes de o corpo
 * terminar de sair**. O Python (sem proxy) recebe a mesma resposta inteira em
 * 17 s; o navegador, atrás do proxy, nunca recebe e pinta "Something went
 * wrong".
 *
 * A SAÍDA QUE NÃO DEPENDE DO PROXY:
 * a rota GRAVA O CACHE EM `sankhya_cache` ANTES de responder. Então a
 * primeira tentativa aquece o cache mesmo falhando, e a segunda volta em
 * menos de 1 s — dentro do limite do proxy.
 *
 * Por isso o retry: a 1ª pode falhar, a 2ª pega o cache. O usuário vê a barra
 * de progresso e o dado aparece em vez de um erro.
 */
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function tentarDetalhePC(ano: number, mes: number, tipo: string): Promise<any> {
  const url = `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${tipo}`
  let ultimo: any = null
  // 3 tentativas: aquecer, pegar do cache, pegar do cache de novo
  for (let i = 0; i < 3; i++) {
    try {
      return await pb.send(url, { method: 'GET' })
    } catch (e: any) {
      ultimo = e
      // backoff curto: o backend já gravou o cache na 1ª tentativa
      await espera(i === 0 ? 1500 : 800)
    }
  }
  throw ultimo
}

function buscarDetalhePC(ano: number, mes: number, tipo: string): Promise<any> {
  const chave = `${ano}-${mes}-${tipo}`
  const existente = cacheDetalhePC.get(chave)
  if (existente) return existente
  const p = tentarDetalhePC(ano, mes, tipo).catch((e: any) => {
    // falha não vira cache: a próxima abertura tenta de novo
    cacheDetalhePC.delete(chave)
    throw e
  })
  cacheDetalhePC.set(chave, p)
  return p
}

function usePerdasConsumo(ano: number, mes: number) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [perdas, setPerdas] = useState<BlocoPC | null>(null)
  const [consumo, setConsumo] = useState<BlocoPC | null>(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await buscarPC(ano, mes)) as any
        if (!vivo) return
        setPerdas(r?.perdas || null)
        setConsumo(r?.consumo || null)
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

  return { carregando, erro, perdas, consumo }
}

/**
 * CARD — itens 8.1 e 9.1
 * M.A à esquerda (NFs do mês) e A.A à direita (valor + variação).
 */
function CardBase({
  titulo,
  descTop,
  dados,
  cor,
  ehPerda,
  carregando,
  erro,
  onAbrir,
}: {
  titulo: string
  descTop: string
  dados: BlocoPC | null
  cor: string
  ehPerda: boolean
  carregando: boolean
  erro: string
  onAbrir: () => void
}) {
  const Icon = ehPerda ? AlertTriangle : CupSoda

  if (erro)
    return (
      <div
        className="w-full bg-white rounded-xl border p-2.5 h-full min-h-[104px] flex flex-col justify-center"
        style={{ borderColor: '#fecaca' }}
      >
        <div className="text-[9.5px] text-red-700 leading-tight">
          {titulo}: {erro}
        </div>
      </div>
    )

  return (
    <button
      type="button"
      onClick={onAbrir}
      disabled={carregando}
      className="w-full text-left bg-white rounded-xl border p-2.5 h-full min-h-[104px] flex flex-col hover:shadow-md transition-shadow disabled:opacity-60"
      style={{ borderColor: '#e5e7eb' }}
    >
      <div className="flex items-start gap-1.5 min-w-0">
        <span
          className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
          style={{ background: cor + '18', color: cor }}
        >
          <Icon className="h-3 w-3" />
        </span>
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-gray-900 leading-tight">{titulo}</div>
          <div className="text-[8.5px] text-gray-500 leading-tight">{descTop}</div>
        </div>
      </div>

      {carregando ? (
        <div className="flex-1 flex items-center mt-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
        </div>
      ) : (
        <div className="flex-1 flex items-center mt-1">
          <div
            className="text-[13px] font-bold tabular-nums leading-tight break-words"
            style={{ color: cor }}
          >
            {brlMil(dados?.total_valor)}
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
          {/*
            ITENS 8.1 e 9.1 — "o card continua não exibindo R$ M.A e % Var M.A
            no canto inferior esquerdo".

            ESTE ERA O BUG: o canto esquerdo mostrava `total_notas` (a
            QUANTIDADE de NFs do mês atual), não o valor do mês anterior.
            O `total_valor_ma` já vinha calculado do backend desde a v0.0.1405 —
            só não era exibido.
          */}
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {brlMil(dados?.total_valor_ma)}
          </div>
          <div
            className="tabular-nums font-semibold whitespace-nowrap leading-none"
            style={{
              color:
                dados?.variacao_ma === null || dados?.variacao_ma === undefined
                  ? '#9ca3af'
                  : dados.variacao_ma >= 0
                    ? '#b91c1c'
                    : '#047857',
            }}
          >
            {dados?.variacao_ma === null || dados?.variacao_ma === undefined
              ? ''
              : (dados.variacao_ma >= 0 ? '+' : '') +
                dados.variacao_ma.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) +
                '%'}
          </div>
        </div>
        <div className="text-right min-w-0">
          <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
            A.A
          </div>
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {brlMil(dados?.total_valor_aa)}
          </div>
          <div
            className="tabular-nums font-semibold whitespace-nowrap leading-none"
            style={{
              color:
                dados?.variacao_aa === null || dados?.variacao_aa === undefined
                  ? '#9ca3af'
                  : dados.variacao_aa >= 0
                    ? '#b91c1c'
                    : '#047857',
            }}
          >
            {dados?.variacao_aa === null || dados?.variacao_aa === undefined
              ? ''
              : (dados.variacao_aa >= 0 ? '+' : '') +
                dados.variacao_aa.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) +
                '%'}
          </div>
        </div>
      </div>
    </button>
  )
}

export function CardPerdas({ ano, mes }: { ano: number; mes: number }) {
  const { carregando, erro, perdas } = usePerdasConsumo(ano, mes)
  const [aberto, setAberto] = useState(false)
  return (
    <>
      <CardBase
        titulo="Perdas"
        descTop="1111 · NF PERDA/DESCARTE"
        dados={perdas}
        cor="#b91c1c"
        ehPerda
        carregando={carregando}
        erro={erro}
        onAbrir={() => setAberto(true)}
      />
      {aberto && <DetalhePC tipo="perda" ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

export function CardConsumo({ ano, mes }: { ano: number; mes: number }) {
  const { carregando, erro, consumo } = usePerdasConsumo(ano, mes)
  const [aberto, setAberto] = useState(false)
  return (
    <>
      <CardBase
        titulo="Consumo"
        descTop="1109 · NF CONSUMO"
        dados={consumo}
        cor="#b45309"
        ehPerda={false}
        carregando={carregando}
        erro={erro}
        onAbrir={() => setAberto(true)}
      />
      {aberto && <DetalhePC tipo="consumo" ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

/**
 * DETALHE DE PERDAS / CONSUMO — 4 NÍVEIS (itens 8a, 8c, 8d, 9)
 * ==============================================================
 * nível 1 loja → nível 2 grupo pai → nível 3 grupo filho → nível 4 produtos.
 *
 * A agregação dos 3 primeiros níveis vem pronta do backend (campo `arvore`),
 * calculada numa única consulta. Os produtos de um subgrupo são filtrados da
 * lista `itens` da MESMA resposta — navegar entre níveis não faz chamada nova.
 */
function DetalhePC({
  tipo,
  ano,
  mes,
  onFechar,
}: {
  tipo: 'perda' | 'consumo'
  ano: number
  mes: number
  onFechar: () => void
}) {
  const [telaCheia, setTelaCheia] = useState(false)
  const [prodTelaCheia, setProdTelaCheia] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)
  const [segundos, setSegundos] = useState(0)

  const [loja, setLoja] = useState<number | null>(null)
  const [pai, setPai] = useState<any>(null)
  const [filho, setFilho] = useState<any>(null)
  const [busca, setBusca] = useState('')

  const ehPerda = tipo === 'perda'
  const cor = ehPerda ? '#b91c1c' : '#b45309'
  const titulo = ehPerda ? 'Perdas' : 'Consumo'

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        // CACHE DE DETALHE POR (ano, mês, tipo) — 28/11/2026
        //
        // Antes chamava pb.send direto: abrir Perdas → 15,5 s; fechar e abrir
        // de novo → outros 15,5 s; abrir Consumo → mais 20 s. Medido no log do
        // backend: a rota responde 200 em ~15 s e o erro que aparecia era
        // `broken pipe` — o navegador desistia da conexão antes da resposta,
        // e a tela pintava "Something went wrong".
        //
        // Com o cache, o segundo clique em qualquer card é instantâneo e a
        // conexão só é aberta quando não há dado — o que reduz muito a chance
        // de o navegador desistir no meio.
        const r = (await buscarDetalhePC(ano, mes, tipo)) as any
        if (vivo) setDados(r)
      } catch (e: any) {
        if (vivo) setErro(e?.message || String(e))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano, mes, tipo])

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

  const arvore = dados?.arvore || {}
  const lojas: any[] = arvore.lojas || []
  const pais: any[] = arvore.grupos_pai || []
  const itensTodos: ItemPC[] = dados?.itens || []

  const paisDaLoja = loja === null ? [] : pais.filter((p) => p.codemp === loja)
  const filhosDoPai = !pai ? [] : pai.filhos || []

  /**
   * PRODUTOS DO SUBGRUPO — BUSCA SOB DEMANDA (28/11/2026)
   *
   * ANTES: filtrados da lista `itens` da carga principal — 5.000 linhas, 1 MB.
   * O navegador cortava a conexão antes de receber tudo (`broken pipe` no log,
   * "Something went wrong" na tela).
   *
   * AGORA: ao abrir um subgrupo o front pede só aquele recorte
   * (`&grupo=<nome>&empresa=<cod>`) — dezenas de linhas, resposta rápida.
   */
  const [produtosGrupo, setProdutosGrupo] = useState<ItemPC[]>([])
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [erroProd, setErroProd] = useState('')

  useEffect(() => {
    if (!filho) {
      setProdutosGrupo([])
      setErroProd('')
      return
    }
    let vivo = true
    setCarregandoProd(true)
    setErroProd('')
    ;(async () => {
      try {
        const u =
          `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${tipo}` +
          `&grupo=${encodeURIComponent(String(filho.grupo || ''))}&empresa=${filho.codemp}`
        const r = (await pb.send(u, { method: 'GET' })) as any
        if (vivo) setProdutosGrupo(r?.itens || [])
      } catch (e: any) {
        if (vivo) setErroProd(e?.message || String(e))
      } finally {
        if (vivo) setCarregandoProd(false)
      }
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filho, ano, mes, tipo])

  const produtosDoFilho = (() => {
    if (!filho) return []
    return produtosGrupo.filter((i) =>
      busca
        ? String(i.descrprod || '')
            .toLowerCase()
            .includes(busca.toLowerCase())
        : true,
    )
  })()

  const nivel = filho ? 4 : pai ? 3 : loja !== null ? 2 : 1

  const abrirLoja = (l: any) => {
    if (loja === l.codemp) {
      setLoja(null)
      return
    }
    setLoja(l.codemp)
    setPai(null)
    setFilho(null)
  }

  const abrirPai = (p: any) => {
    if (pai && pai.codgrupo === p.codgrupo && pai.codemp === p.codemp) {
      setPai(null)
      return
    }
    setPai(p)
    setFilho(null)
  }

  const abrirFilho = (f: any) => {
    if (filho && filho.codgrupo === f.codgrupo && filho.codemp === f.codemp) {
      setFilho(null)
      return
    }
    setFilho(f)
    setBusca('')
  }

  const recorte = (() => {
    if (filho) return filho
    if (pai) return pai
    if (loja !== null) return lojas.find((l) => l.codemp === loja) || null
    return null
  })()
  const rotuloRecorte = filho
    ? `${filho.grupo} · ${filho.empresa}`
    : pai
      ? `${pai.grupo} · ${pai.empresa}`
      : loja !== null
        ? lojas.find((l) => l.codemp === loja)?.empresa || ''
        : `Consolidado · ${lojas.length} lojas`

  const brlPC = (v?: number | null) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const numPC = (v?: number | null, dec = 2) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

  const totRecorte = (() => {
    if (recorte) return recorte
    /**
     * CONSOLIDADO — soma as lojas e recalcula o % Perda.
     *
     * Percentual NÃO soma: é `soma(custo) ÷ soma(cmv_base)`. Cada loja traz o
     * próprio `cmv_base` do backend, então a base do consolidado é a soma
     * delas — a mesma régua usada em cada nível.
     */
    const t = lojas.reduce(
      (a, l) => ({
        itens: a.itens + (l.itens || 0),
        unidades: a.unidades + (l.unidades || 0),
        custo: a.custo + (l.custo || 0),
        notas: a.notas + (l.notas || 0),
        cmvBase: a.cmvBase + (l.cmv_base || 0),
      }),
      { itens: 0, unidades: 0, custo: 0, notas: 0, cmvBase: 0 },
    )
    return {
      itens: t.itens,
      unidades: t.unidades,
      custo: t.custo,
      notas: t.notas,
      perc_perda: t.cmvBase ? Math.round((t.custo / t.cmvBase) * 10000) / 100 : null,
    }
  })()

  const pct = Math.min(95, Math.round((segundos / 90) * 100))

  /**
   * NOME DA LINHA EM CADA NÍVEL — corrigido em 30/11/2026 (itens 8b e 9.1)
   *
   * O DONO RELATOU: "ao abrir nível 2 grupo pai não está exibindo na coluna
   * 'Descrição do Grupo pai' somente o nome do Grupo Pai — está exibindo
   *  nome da empresa + grupo pai [CAMPOS DOS GOYT - HORTIFRUTI]".
   *
   * CAUSA: concatenava empresa + grupo sempre que os dois existiam. No nível
   * 2 existem, e a coluna "Descrição do Grupo pai" mostrava a loja junto.
   *
   * A loja já está na trilha acima do cabeçalho. Repetir em cada linha é
   * ruído e aperta a coluna.
   */
  const nomeDoNivel = (o: any) => {
    // grupo tem precedência: nos níveis 2 e 3 a coluna é do GRUPO
    if (o.grupo) return String(o.grupo)
    return `${o.codemp} · ${o.empresa}`
  }

  const rodapeNivel = (lista: any[]) => {
    const t = lista.reduce(
      (a, o) => ({
        itens: a.itens + (o.itens || 0),
        unidades: a.unidades + (o.unidades || 0),
        custo: a.custo + (o.custo || 0),
        notas: a.notas + (o.notas || 0),
      }),
      { itens: 0, unidades: 0, custo: 0, notas: 0 },
    )
    return (
      <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
        <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">TOTAL ({lista.length})</td>
        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
          {numPC(t.itens, 0)}
        </td>
        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
          {numPC(t.unidades)}
        </td>
        <td className="px-2 py-2 text-right tabular-nums font-bold" style={{ color: cor }}>
          {brlPC(t.custo)}
        </td>
        <td className="px-1 py-2 text-right tabular-nums font-semibold text-gray-600">
          {numPC(t.notas, 0)}
        </td>
        {/* % Perda do conjunto = custo total ÷ CMV total da(s) loja(s) */}
        <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-800">
          {(() => {
            const cmv = lista.reduce((a, o) => a + (o.cmv_base || 0), 0)
            if (!cmv) return <span className="text-gray-300">—</span>
            return (
              <>
                {((t.custo / cmv) * 100).toLocaleString('pt-BR', {
                  maximumFractionDigits: 2,
                })}
                %
              </>
            )
          })()}
        </td>
      </tr>
    )
  }

  /**
   * TABELA DOS NÍVEIS 1-3 — AGORA COM GridConfiguravel (itens 8c/9c, 29/11/2026)
   * =========================================================================
   * Era uma `<table>` direta. O dono pediu, em TODOS os níveis:
   *   "colunas reorganizáveis, redimensionáveis por clique e arrasto,
   *    ordenáveis por clique, exibir/ocultar/renomear por botão no canto
   *    superior direito"
   *
   * O `GridConfiguravel` já fazia tudo isso no nível de produtos; aqui passou
   * a valer também para loja, grupo pai e grupo filho. O rodapé usa
   * `rodapePorColuna`, que sobrevive a ocultar/arrastar (correção do item 11).
   *
   * A chave do grid muda por nível + tipo (perda/consumo) para cada tela
   * guardar a sua própria configuração de colunas.
   */
  const TabelaNivel = ({
    lista,
    rotulo,
    rotuloChave,
    aoClicar,
  }: {
    lista: any[]
    rotulo: string
    /** sufixo da chave do grid — separa a configuração de cada nível */
    rotuloChave: string
    aoClicar: (o: any) => void
  }) => {
    const t = lista.reduce(
      (a, o) => ({
        itens: a.itens + (o.itens || 0),
        unidades: a.unidades + (o.unidades || 0),
        custo: a.custo + (o.custo || 0),
        notas: a.notas + (o.notas || 0),
        cmvBase: a.cmvBase + (o.cmv_base || 0),
      }),
      { itens: 0, unidades: 0, custo: 0, notas: 0, cmvBase: 0 },
    )

    const colunas: ColunaGrid<any>[] = [
      {
        key: 'nome',
        titulo: rotulo,
        largura: 300,
        min: 140,
        fixa: true,
        render: (o: any) => (
          <span className="text-gray-900 truncate block" title={nomeDoNivel(o)}>
            {nomeDoNivel(o)}
          </span>
        ),
        valorOrdenacao: (o: any) => nomeDoNivel(o),
      },
      {
        // itens 8b/8c/8d: "Qtd NFs" vem ANTES de "Qtd itens", na ordem que o
        // dono especificou para os níveis 2 e 3.
        key: 'notas',
        titulo: 'Qtd NFs',
        largura: 92,
        min: 70,
        alinhamento: 'right',
        render: (o: any) => <span className="tabular-nums text-gray-500">{numPC(o.notas, 0)}</span>,
        valorOrdenacao: (o: any) => o.notas || 0,
      },
      {
        key: 'itens',
        titulo: 'Qtd itens',
        largura: 92,
        min: 70,
        alinhamento: 'right',
        render: (o: any) => <span className="tabular-nums text-gray-600">{numPC(o.itens, 0)}</span>,
        valorOrdenacao: (o: any) => o.itens || 0,
      },
      {
        key: 'unidades',
        titulo: 'Soma de unidades',
        largura: 130,
        min: 90,
        alinhamento: 'right',
        render: (o: any) => <span className="tabular-nums text-gray-600">{numPC(o.unidades)}</span>,
        valorOrdenacao: (o: any) => o.unidades || 0,
      },
      {
        key: 'custo',
        titulo: 'Soma de custo',
        largura: 128,
        min: 95,
        alinhamento: 'right',
        render: (o: any) => (
          <span className="tabular-nums font-semibold" style={{ color: cor }}>
            {brlPC(o.custo)}
          </span>
        ),
        valorOrdenacao: (o: any) => o.custo || 0,
      },
      {
        key: 'perc_perda',
        titulo: '% Perda',
        largura: 95,
        min: 75,
        alinhamento: 'right',
        render: (o: any) =>
          o.perc_perda === null || o.perc_perda === undefined ? (
            <span className="text-gray-300">—</span>
          ) : (
            <span
              className="tabular-nums font-semibold"
              style={{ color: o.perc_perda > 10 ? '#b91c1c' : '#374151' }}
            >
              {o.perc_perda.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
            </span>
          ),
        valorOrdenacao: (o: any) => o.perc_perda || 0,
      },
    ]

    return (
      <GridConfiguravel
        generico={null as unknown as any}
        id={'pc-nivel-' + tipo + '-' + rotuloChave}
        linhas={lista}
        alturaMax={520}
        chaveLinha={(o: any, i: number) =>
          String(o.codemp ?? '') + '-' + String(o.codgrupo ?? '') + '-' + i
        }
        vazio="Nenhum registro neste nível."
        onDoubleClickLinha={aoClicar}
        colunas={colunas}
        rodapePorColuna={{
          nome: `TOTAL (${lista.length})`,
          itens: numPC(t.itens, 0),
          unidades: numPC(t.unidades),
          custo: brlPC(t.custo),
          notas: numPC(t.notas, 0),
          // % do conjunto = custo ÷ CMV — percentual não soma
          perc_perda: t.cmvBase ? (
            `${((t.custo / t.cmvBase) * 100).toLocaleString('pt-BR', {
              maximumFractionDigits: 2,
            })}%`
          ) : (
            <span className="text-gray-300">—</span>
          ),
        }}
      />
    )
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
      onClick={onFechar}
    >
      <div
        className={cn(
          'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
          // ITEM 0c/0d (30/11/2026): o drilldown abre em tela cheia.
          'max-w-none h-screen rounded-none',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900">{titulo} — Casafruti</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                CODTIPOPER {dados?.top || (ehPerda ? '1111' : '1109')} ·{' '}
                {dados?.descricao_top || (ehPerda ? 'NF PERDA/DESCARTE' : 'NF CONSUMO')} ·{' '}
                {dados?.periodo || ''}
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

          <div className="flex items-center gap-1.5 mt-2 text-[11px] flex-wrap">
            <button
              type="button"
              onClick={() => {
                setLoja(null)
                setPai(null)
                setFilho(null)
              }}
              disabled={nivel === 1}
              className={cn(
                'h-6 px-2 rounded border inline-flex items-center gap-1',
                nivel === 1
                  ? 'text-gray-400 border-gray-200 cursor-default'
                  : 'text-gray-700 hover:bg-gray-50',
              )}
              style={nivel === 1 ? undefined : { borderColor: '#d1d5db' }}
            >
              <ArrowLeft className="h-3 w-3" />
              Lojas
            </button>
            {loja !== null && (
              <>
                <span className="text-gray-300">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setPai(null)
                    setFilho(null)
                  }}
                  className="h-6 px-2 rounded border inline-flex items-center max-w-[190px] text-gray-700 hover:bg-gray-50"
                  style={{ borderColor: '#d1d5db' }}
                >
                  <span className="truncate">
                    {lojas.find((l) => l.codemp === loja)?.empresa || ''}
                  </span>
                </button>
              </>
            )}
            {pai && (
              <>
                <span className="text-gray-300">/</span>
                <button
                  type="button"
                  onClick={() => setFilho(null)}
                  className="h-6 px-2 rounded border inline-flex items-center max-w-[190px] text-gray-700 hover:bg-gray-50"
                  style={{ borderColor: '#d1d5db' }}
                >
                  <span className="truncate">{pai.grupo}</span>
                </button>
              </>
            )}
            {filho && (
              <>
                <span className="text-gray-300">/</span>
                <span className="h-6 px-2 rounded border border-gray-300 inline-flex items-center bg-gray-50 text-gray-900 font-semibold max-w-[200px]">
                  <span className="truncate">{filho.grupo}</span>
                </span>
              </>
            )}
            <span className="text-[10px] text-gray-400 ml-1">duplo clique desce</span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
            <span
              className="inline-flex items-center rounded px-1.5 py-0.5"
              style={{ background: '#f3f4f6', color: '#4b5563' }}
            >
              {rotuloRecorte}
            </span>
            <span className="text-gray-600">
              Itens: <strong className="tabular-nums">{numPC(totRecorte.itens, 0)}</strong>
            </span>
            <span className="text-gray-600">
              Unidades: <strong className="tabular-nums">{numPC(totRecorte.unidades)}</strong>
            </span>
            <span className="text-gray-600">
              Custo:{' '}
              <strong className="tabular-nums" style={{ color: cor }}>
                {brlPC(totRecorte.custo)}
              </strong>
            </span>
            <span className="text-gray-600">
              NFs: <strong className="tabular-nums">{numPC(totRecorte.notas, 0)}</strong>
            </span>
            {/*
              ITEM 9c (29/11/2026): "os dados no resumo do cabeçalho sempre
              devem se referir ao filtro/loja/linha clicada".

              Itens, Unidades, Custo e NFs já seguiam (`recorte`). Faltava o
              % Perda — que é justamente o número que se olha.
              `totRecorte.perc_perda` vem calculado do backend por nível
              (custo ÷ CMV da loja), e para o consolidado é recalculado aqui
              com os mesmos valores do recorte.
            */}
            <span
              className="inline-flex items-center rounded px-1.5 py-0.5 font-semibold tabular-nums"
              style={{ background: '#ecfdf5', color: '#047857' }}
              title="% Perda = Soma do custo ÷ CMV da loja filtrada"
            >
              % Perda:{' '}
              {totRecorte.perc_perda === null || totRecorte.perc_perda === undefined
                ? '—'
                : `${Number(totRecorte.perc_perda).toLocaleString('pt-BR', {
                    maximumFractionDigits: 2,
                  })}%`}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3">
          {carregando && (
            <div className="px-2 py-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-semibold text-gray-700 inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-500" />
                  Calculando {titulo.toLowerCase()} das lojas…
                </span>
                <span className="text-[10.5px] text-gray-500 tabular-nums">
                  {segundos}s · {pct}%
                </span>
              </div>
              <div
                className="h-1.5 w-full rounded-full overflow-hidden"
                style={{ background: '#e5e7eb' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: pct + '%', background: cor }}
                />
              </div>
            </div>
          )}

          {erro && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erro}
            </div>
          )}

          {!carregando && dados && arvore.erro && (
            <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
              A árvore por grupo não pôde ser calculada: {String(arvore.erro)}
            </div>
          )}

          {!carregando && dados && nivel === 1 && (
            <>
              <TabelaNivel
                lista={lojas}
                rotulo="Empresa / Loja"
                rotuloChave="loja"
                aoClicar={abrirLoja}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique numa loja para ver os grupos.
              </div>
            </>
          )}

          {!carregando && dados && nivel === 2 && (
            <>
              <TabelaNivel
                lista={paisDaLoja}
                /* item 8b: o dono pediu a coluna "Descrição do Grupo pai" */
                rotulo="Descrição do Grupo pai"
                rotuloChave="pai"
                aoClicar={abrirPai}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique num grupo para ver os subgrupos.
              </div>
            </>
          )}

          {!carregando && dados && nivel === 3 && (
            <>
              <TabelaNivel
                lista={filhosDoPai}
                rotulo="Grupo filho"
                rotuloChave="filho"
                aoClicar={abrirFilho}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique num subgrupo para ver os produtos.
              </div>
            </>
          )}

          {/* NÍVEL 4 — produtos em tela própria (itens 8a, 8c e 9) */}
          {!carregando && dados && nivel === 4 && filho && (
            <div
              className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4"
              onClick={() => setFilho(null)}
            >
              <div
                className={cn(
                  'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
                  prodTelaCheia
                    ? 'max-w-none h-screen rounded-none'
                    : 'max-w-none h-screen rounded-none',
                )}
                onClick={(ev) => ev.stopPropagation()}
              >
                <div
                  className="px-4 py-3 border-b shrink-0 flex items-start justify-between gap-2"
                  style={{ borderColor: '#e5e7eb' }}
                >
                  <div className="min-w-0">
                    <h4 className="text-[14px] font-bold text-gray-900">
                      Produtos · {filho.grupo}
                    </h4>
                    {/*
                      BUG CORRIGIDO 28/11/2026: mostrava "753 produtos" — o
                      tamanho era o do TOTAL de itens do recorte anterior
                      (`itensTodos`), não do subgrupo. Agora usa a lista real
                      que veio da chamada sob demanda.
                    */}
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {[pai?.empresa || filho.empresa, dados?.periodo, 'TOP ' + (dados?.top || '')]
                        .filter(Boolean)
                        .join(' · ')}
                      {carregandoProd
                        ? ' · carregando…'
                        : ' · ' + numPC(produtosDoFilho.length, 0) + ' produtos'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="relative mr-1">
                      <Search className="h-3 w-3 absolute left-2 top-2 text-gray-400" />
                      <input
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        placeholder="Buscar…"
                        className="h-7 pl-6 pr-2 rounded border text-[11px] w-40"
                        style={{ borderColor: '#d1d5db' }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setProdTelaCheia((v) => !v)}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
                      title={prodTelaCheia ? 'Restaurar' : 'Tela cheia'}
                    >
                      {prodTelaCheia ? (
                        <Minimize2 className="h-4 w-4" />
                      ) : (
                        <Maximize2 className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilho(null)}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
                      title="Voltar"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-auto px-3 pb-3">
                  {carregandoProd && (
                    <div className="py-3">
                      {/* itens 8e / 9a: barra de progresso ao abrir nível */}
                      <BarraProgresso
                        ativo={carregandoProd}
                        rotulo={'Carregando produtos de ' + filho.grupo}
                        estimativaMs={30000}
                      />
                    </div>
                  )}
                  {erroProd && (
                    <div className="p-2 mb-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                      {erroProd}
                    </div>
                  )}
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'pc-prod-' + tipo + '-' + filho.codgrupo}
                    linhas={produtosDoFilho}
                    alturaMax={prodTelaCheia ? 620 : 400}
                    chaveLinha={(i: any) => String(i.codprod)}
                    vazio="Sem produtos neste subgrupo."
                    rodape={
                      /*
                        ITEM 8b/9b — RODAPÉ (29/11/2026)
                        "Linha total no rodapé deve exibir como custo =
                         (Soma R$ custo total ÷ soma qtd do item)"

                        Ou seja: o rodapé da coluna "R$ Custo unitário" NÃO é a
                        soma dos unitários (isso não significaria nada) — é o
                        custo médio ponderado do conjunto. Era o pedido e é o
                        único número que fecha.

                        Ordem das colunas agora (8):
                          data · descrprod · codprod · qtd · custo_unit ·
                          valor(custo total) · nf_unit · nf_valor · cmv_pct
                      */
                      <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                        <td className="px-2 py-2" />
                        <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                          TOTAL ({produtosDoFilho.length})
                        </td>
                        <td className="px-2 py-2" />
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
                          {numPC(produtosDoFilho.reduce((a, i) => a + (i.qtd || 0), 0))}
                        </td>
                        {/* custo unitário médio = custo total ÷ qtd total */}
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                          {(() => {
                            const q = produtosDoFilho.reduce((a, i) => a + (i.qtd || 0), 0)
                            const c = produtosDoFilho.reduce((a, i) => a + (i.valor || 0), 0)
                            return q ? brlPC(c / q) : '—'
                          })()}
                        </td>
                        <td
                          className="px-2 py-2 text-right tabular-nums font-bold"
                          style={{ color: cor }}
                        >
                          {brlPC(produtosDoFilho.reduce((a, i) => a + (i.valor || 0), 0))}
                        </td>{' '}
                        {/* R$ NF unitário: média ponderada = NF total ÷ qtd total */}
                        <td className="px-2 py-2 text-right tabular-nums text-gray-600">
                          {(() => {
                            const q = produtosDoFilho.reduce((a, i) => a + (i.qtd || 0), 0)
                            const nf = produtosDoFilho.reduce((a, i) => a + (i.nf_valor || 0), 0)
                            return q ? brlPC(nf / q) : '—'
                          })()}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
                          {brlPC(produtosDoFilho.reduce((a, i) => a + (i.nf_valor || 0), 0))}
                        </td>
                        {/* % CMV do conjunto = custo total ÷ NF total */}
                        <td className="px-2 py-2 text-right tabular-nums font-bold">
                          {(() => {
                            const custo = produtosDoFilho.reduce((a, i) => a + (i.valor || 0), 0)
                            const nf = produtosDoFilho.reduce((a, i) => a + (i.nf_valor || 0), 0)
                            if (!nf) return <span className="text-gray-300">—</span>
                            const p = (custo / nf) * 100
                            return (
                              <span style={{ color: p > 100 ? '#b91c1c' : '#047857' }}>
                                {p.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
                              </span>
                            )
                          })()}
                        </td>
                      </tr>
                    }
                    colunas={[
                       *
                       * O dono: "Separe em coluna exclusiva o código do produto
=======
                      /**
                       * CÓDIGO EM COLUNA PRÓPRIA, ANTES DA DESCRIÇÃO
                       * 30/11 e 01/12/2026 — reforçado a pedido do dono:
                       * "separar em coluna exclusiva o código do produto e
                       *  descrição do produto" em TODOS os cards que têm o
                       *  nível "produtos do subgrupo".
                       *
=======
                       *
                       * O dono: "Separe em coluna exclusiva o código do produto
                       *  da coluna produto na tela de produtos do subgrupo".
                       *
                       * A coluna existia, mas DEPOIS da descrição. Numa grade
                       * larga, ler "MORANGO EXTRA 900G" e procurar o código à
                       * direita em outra coluna quebra a leitura linha a linha.
                       *
                       * Código primeiro, descrição depois — é a ordem da nota
                       * fiscal e do ERP.
                       */
                      {
                        key: 'codprod',
                        titulo: 'Código',
                        largura: 85,
                        min: 65,
                        fixa: true,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-600 font-medium">
                            {i.codprod}
                          </span>
                        ),
                        valorOrdenacao: (i: any) => i.codprod,
                      },
                      {
                        key: 'descrprod',
                        titulo: 'Descrição do produto',
                        largura: 320,
                        min: 160,
                        render: (i: any) => (
                          <span className="text-gray-900 truncate block" title={i.descrprod}>
                            {i.descrprod}
                          </span>
                        ),
                        valorOrdenacao: (i: any) => i.descrprod,
                      },

                      /**
                       * DATA DA NF POR PRODUTO — 29/11/2026 (pedido do dono).
                       *
                       * A coluna antiga repetia "Mês 11/2026" em todas as
                       * linhas e não informava nada. Agora mostra a data REAL
                       * da NOTA que lançou aquele produto:
                       *   uma nota no mês  → "05/11/2026"
                       *   várias notas     → "05–22/11/2026" (primeira e última)
                       * O backend devolve data_ini e data_fim do período.
                       */
                      {
                        key: 'data',
                        titulo: 'Data da NF',
                        largura: 118,
                        min: 95,
                        alinhamento: 'center' as const,
                        render: (i: any) => {
                          const a = i.data_ini || ''
                          const b = i.data_fim || ''
                          if (!a && !b) return <span className="text-gray-300">—</span>
                          const txt = !b || a === b ? a : `${a}–${b}`
                          return (
                            <span className="tabular-nums text-gray-600" title={txt}>
                              {txt}
                            </span>
                          )
                        },
                        valorOrdenacao: (i: any) => {
                          const d = i.data_ini || ''
                          // dd/mm/aaaa → aaaammdd para ordenar corretamente
                          const p = d.split('/')
                          return p.length === 3 ? Number(p[2] + p[1] + p[0]) : 0
                        },
                      },
                      {
                        key: 'qtd',
                        titulo: 'Qtd do item',
                        largura: 110,
                        min: 85,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-700">{numPC(i.qtd)}</span>
                        ),
                        valorOrdenacao: (i: any) => i.qtd,
                      },
                      {
                        key: 'custo_unit',
                        titulo: 'R$ Custo unitário',
                        largura: 130,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-600">{brlPC(i.custo_unit)}</span>
                        ),
                        valorOrdenacao: (i: any) => i.custo_unit,
                      },
                      {
                        key: 'valor',
                        titulo: 'R$ Custo total',
                        largura: 135,
                        min: 100,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums font-semibold" style={{ color: cor }}>
                            {brlPC(i.valor)}
                          </span>
                        ),
                        valorOrdenacao: (i: any) => i.valor,
                      },
                      /*
                        TRÊS COLUNAS NOVAS — 29/11/2026 (item "c" do dono)
                        ====================================================
                        R$ Custo total já existia, mas calculado do VLRTOT da
                        nota. Agora vem de `QTD × CUSSEMICM` (regra Casafruti).

                        R$ NF é o preço DA NOTA FISCAL. Comparar as duas mostra
                        onde o ERP lançou valor diferente do custo médio — nos
                        TOPs 1111/1109 eles costumam bater, mas quando divergem
                        é sinal de preço de transferência.
                      */
                      {
                        key: 'nf_unit',
                        titulo: 'R$ NF unitário',
                        largura: 125,
                        min: 95,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-500">{brlPC(i.nf_unit)}</span>
                        ),
                        valorOrdenacao: (i: any) => i.nf_unit || 0,
                      },
                      {
                        key: 'nf_valor',
                        titulo: 'R$ NF',
                        largura: 130,
                        min: 100,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-700">{brlPC(i.nf_valor)}</span>
                        ),
                        valorOrdenacao: (i: any) => i.nf_valor || 0,
                      },
                      {
                        key: 'cmv_pct',
                        titulo: '% CMV',
                        largura: 95,
                        min: 75,
                        alinhamento: 'right' as const,
                        render: (i: any) =>
                          i.cmv_pct === null || i.cmv_pct === undefined ? (
                            <span className="text-gray-300">—</span>
                          ) : (
                            <span
                              className="tabular-nums font-semibold"
                              style={{ color: i.cmv_pct > 100 ? '#b91c1c' : '#047857' }}
                            >
                              {i.cmv_pct.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
                            </span>
                          ),
                        valorOrdenacao: (i: any) => i.cmv_pct || 0,
                      },
                    ]}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          className="px-4 py-2 border-t text-[10px] text-gray-500 flex items-center justify-between shrink-0"
          style={{ borderColor: '#e5e7eb' }}
        >
          <span>Fonte: TGFCAB + TGFITE + TGFCUS (sem AD_*)</span>
          <span>Valor = QTDNEG × custo médio · TOP {ehPerda ? '1111' : '1109'}</span>
        </div>
      </div>
    </div>
  )
}
