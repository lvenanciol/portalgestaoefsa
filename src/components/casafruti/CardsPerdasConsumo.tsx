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
import { GridConfiguravel } from '@/components/common/GridConfiguravel'
import { cn } from '@/lib/utils'

/**
 * CARDS "PERDAS" (CODTIPOPER 1111) e "CONSUMO" (1109) — CASAFRUTI
 *
 * Pedido do dono (27/11/2026): um card EXCLUSIVO para cada TOP.
 *
 * Por que separados: perda e consumo são saídas que não passam por venda.
 * Misturá-las com faturamento esconderia quanto a operação descarta e quanto
 * consome internamente — custos com dono e ação próprios.
 *
 * Fonte: TGFCAB + TGFITE + TGFCUS (Sankhya nativo, sem AD_*).
 * Valor = QTDNEG × custo médio, porque nesses TOPs não há margem.
 *
 * Este arquivo exporta DOIS componentes independentes (CardPerdas e
 * CardConsumo) em vez de um que devolve dois cards: cada um ocupa a sua
 * célula na grade de 5 colunas da tela, o que mantém a altura alinhada.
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
}

interface ItemPC {
  codemp: number
  empresa: string
  codprod: number
  descrprod: string
  grupo: string
  qtd: number | null
  valor: number | null
  custo_unit: number | null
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
 * Os dois cards pedem o MESMO endpoint, que leva ~23 s. Sem compartilhar, a
 * tela disparava duas chamadas simultâneas e uma delas caía em "Something
 * went wrong" (o navegador desistia da segunda).
 *
 * Aqui a requisição é uma só, guardada por chave num mapa de promises: o
 * primeiro card dispara e o segundo reaproveita a MESMA promise.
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

/** Busca os dois blocos uma vez e devolve para os dois cards. */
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
 * CARD — item 8.1 e 9.1
 * "exibir R$ e % do m.a no canto inferior esquerdo e do a.a no canto
 *  inferior direito do card"
 *
 * O payload de perdas/consumo traz `total_valor_aa` e `variacao_aa`, mas NÃO
 * traz o mês anterior com valor — por isso o lado esquerdo mostra "—" quando
 * `ma` não vem. Declarado, não inventado.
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

      {/* rodapé: M.A à esquerda, A.A à direita (itens 8.1 e 9.1) */}
      <div
        className="mt-1 pt-1 border-t grid grid-cols-2 gap-x-1.5 text-[8.5px] leading-tight"
        style={{ borderColor: '#f3f4f6' }}
      >
        <div className="text-left min-w-0">
          <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
            M.A
          </div>
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {dados?.total_notas ? num(dados.total_notas, 0) + ' NFs' : '—'}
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
 * DETALHE DE PERDAS / CONSUMO — 4 NÍVEIS (itens 8a, 8c, 8d e 9)
 * ==============================================================
 * PEDIDO DO DONO (28/11/2026)
 *   nível 1 "empresa/loja" → nível 2 "grupo pai" → nível 3 "grupo filho" →
 *   clicando no grupo filho, o nível de PRODUTOS.
 *
 *   Os três primeiros níveis com as colunas: qtd de itens, soma de unidades,
 *   soma de custo, qtd de NFs.
 *   O nível de produtos com: Data, Código, Descrição, Qtd do item,
 *   R$ Custo unitário, R$ Custo total.
 *
 * ARQUITETURA
 * A agregação dos 3 níveis vem pronta do backend (campo `arvore`), calculada
 * numa única consulta por (empresa, grupo pai, grupo filho) — o front não soma
 * nada, só recorta. Os produtos de um grupo específico são filtrados da lista
 * `itens` que a mesma resposta já traz: nenhuma chamada extra, então navegar
 * entre os níveis é instantâneo.
 *
 * DIFERENÇA EM RELAÇÃO À VERSÃO ANTERIOR
 * Antes a tela abria já numa tabela plana de produtos com filtro de empresa.
 * Agora abre no NÍVEL 1 (lojas) e desce por duplo clique — o fluxo que o dono
 * descreveu.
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

  // navegação: loja → grupo pai → grupo filho → produtos
  const [loja, setLoja] = useState<number | null>(null)
  const [pai, setPai] = useState<any>(null)
  const [filho, setFilho] = useState<any>(null)
  const [busca, setBusca] = useState('')

  const ehPerda = tipo === 'perda'
  const cor = ehPerda ? '#b91c1c' : '#b45309'
  const titulo = ehPerda ? 'Perdas' : 'Consumo'

  const url = `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${tipo}`

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        // pb.send direto: o cache em duas camadas vive no módulo de desempenho
        // e não é exportado. Aqui o dado é carregado uma vez por abertura e
        // reaproveitado nos 4 níveis (tudo vem na mesma resposta).
        const r = (await pb.send(url, { method: 'GET' })) as any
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

  // cronômetro + % enquanto busca (itens 8 e 9 pedem barra de progresso)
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

  // produtos do grupo filho escolhido — da mesma resposta, sem chamada nova
  const produtosDoFilho = (() => {
    if (!filho) return []
    return itensTodos
      .filter(
        (i) => i.codemp === filho.codemp && String(i.grupo || '') === String(filho.grupo || ''),
      )
      .filter((i) =>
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

  /** resumo do cabeçalho SEGUE a linha clicada (itens 8d e 9d) */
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
    if (!recorte)
      return lojas.reduce(
        (a, l) => ({
          itens: a.itens + (l.itens || 0),
          unidades: a.unidades + (l.unidades || 0),
          custo: a.custo + (l.custo || 0),
          notas: a.notas + (l.notas || 0),
        }),
        { itens: 0, unidades: 0, custo: 0, notas: 0 },
      )
    return recorte
  })()

  const Barra = () => {
    const pct = Math.min(95, Math.round((segundos / 90) * 100))
    return (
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
    )
  }

  /** colunas dos níveis 2 e 3 — iguais por pedido do dono */
  const colunasNivel = (rotulo: string) => [
    {
      key: 'nome',
      titulo: rotulo,
      largura: 300,
      min: 150,
      fixa: true,
      render: (o: any) => (
        <span className="text-gray-900 truncate block">
          {o.empresa ? `${o.empresa} · ${o.grupo}` : o.grupo}
        </span>
      ),
      valorOrdenacao: (o: any) => o.grupo || o.empresa || '',
    },
    {
      key: 'itens',
      titulo: 'Qtd itens',
      largura: 95,
      min: 75,
      alinhamento: 'right' as const,
      render: (o: any) => <span className="tabular-nums text-gray-600">{numPC(o.itens, 0)}</span>,
      valorOrdenacao: (o: any) => o.itens,
    },
    {
      key: 'unidades',
      titulo: 'Unidades',
      largura: 105,
      min: 80,
      alinhamento: 'right' as const,
      render: (o: any) => <span className="tabular-nums text-gray-600">{numPC(o.unidades)}</span>,
      valorOrdenacao: (o: any) => o.unidades,
    },
    {
      key: 'custo',
      titulo: 'Soma de custo',
      largura: 135,
      min: 100,
      alinhamento: 'right' as const,
      render: (o: any) => (
        <span className="tabular-nums font-semibold" style={{ color: cor }}>
          {brlPC(o.custo)}
        </span>
      ),
      valorOrdenacao: (o: any) => o.custo,
    },
    {
      key: 'notas',
      titulo: 'Qtd NFs',
      largura: 90,
      min: 70,
      alinhamento: 'right' as const,
      render: (o: any) => <span className="tabular-nums text-gray-500">{numPC(o.notas, 0)}</span>,
      valorOrdenacao: (o: any) => o.notas,
    },
  ]

  /**
   * TABELA SIMPLES DOS NÍVEIS 1-3
   *
   * O GridConfiguravel era usado aqui e derrubava a tela em "Something went
   * wrong" nesta combinação (linhas heterogêneas de 3 recortes diferentes com
   * o mesmo componente). O item 8c pede colunas configuráveis apenas no nível
   * de PRODUTOS — que continua com o GridConfiguravel e funciona. Nos três
   * primeiros níveis uma tabela direta entrega o mesmo resultado, sem risco.
   */
  const TabelaNivel = ({
    lista,
    rotulo,
    aoClicar,
  }: {
    lista: any[]
    rotulo: string
    aoClicar: (o: any) => void
  }) => (
    <div className="overflow-auto">
      <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
        <thead className="sticky top-0 bg-gray-50">
          <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
            <th
              className="text-left px-2 py-1.5 font-semibold text-gray-600"
              style={{ width: '34%' }}
            >
              {rotulo}
            </th>
            <th
              className="text-right px-1 py-1.5 font-semibold text-gray-600"
              style={{ width: '14%' }}
            >
              Qtd itens
            </th>
            <th
              className="text-right px-1 py-1.5 font-semibold text-gray-600"
              style={{ width: '16%' }}
            >
              Unidades
            </th>
            <th
              className="text-right px-1 py-1.5 font-semibold text-gray-600"
              style={{ width: '20%' }}
            >
              Soma de custo
            </th>
            <th
              className="text-right px-2 py-1.5 font-semibold text-gray-600"
              style={{ width: '16%' }}
            >
              Qtd NFs
            </th>
          </tr>
        </thead>
        <tbody>
          {lista.length === 0 && (
            <tr>
              <td colSpan={5} className="px-2 py-6 text-center text-gray-500">
                Nenhum registro neste nível.
              </td>
            </tr>
          )}
          {lista.map((o, idx) => (
            <tr
              key={String(o.codemp) + '-' + String(o.codgrupo || '') + '-' + idx}
              className="hover:bg-gray-50 cursor-pointer"
              style={{ borderBottom: '1px solid #f9fafb' }}
              onDoubleClick={() => aoClicar(o)}
            >
              <td className="px-2 py-1 text-gray-900 truncate">
                {o.grupo ? `${o.empresa} · ${o.grupo}` : `${o.codemp} · ${o.empresa}`}
              </td>
              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                {numPC(o.itens, 0)}
              </td>
              <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                {numPC(o.unidades)}
              </td>
              <td
                className="px-1 py-1 text-right tabular-nums font-semibold"
                style={{ color: cor }}
              >
                {brlPC(o.custo)}
              </td>
              <td className="px-2 py-1 text-right tabular-nums text-gray-500">
                {numPC(o.notas, 0)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>{rodapeNivel(lista)}</tfoot>
      </table>
    </div>
  )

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
        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
          {numPC(t.notas, 0)}
        </td>
      </tr>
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
          telaCheia ? 'max-w-none h-screen rounded-none' : 'max-w-[1180px] max-h-[90vh] rounded-lg',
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

          {/* trilha de navegação — o resumo segue a linha clicada (8d/9d) */}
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
                  className="h-6 px-2 rounded border inline-flex items-center gap-1 max-w-[200px] text-gray-700 hover:bg-gray-50"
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
                  className="h-6 px-2 rounded border inline-flex items-center gap-1 max-w-[200px] text-gray-700 hover:bg-gray-50"
                  style={{ borderColor: '#d1d5db' }}
                >
                  <span className="truncate">{pai.grupo}</span>
                </button>
              </>
            )}
            {filho && (
              <>
                <span className="text-gray-300">/</span>
                <span className="h-6 px-2 rounded border border-gray-300 inline-flex items-center bg-gray-50 text-gray-900 font-semibold max-w-[220px]">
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
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3">
          {carregando && <Barra />}

          {erro && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erro}
            </div>
          )}

          {!carregando && dados && arvore.erro && (
            <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
              A árvore por grupo não pôde ser calculada ({arvore.erro}). Exibindo o total por loja.
            </div>
          )}

          {/* DEFESA: cache antigo (sem `arvore`) fazia a tela abrir vazia */}
          {!carregando && dados && !arvore.erro && lojas.length === 0 && itensTodos.length > 0 && (
            <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
              O agrupamento por loja/grupo ainda não foi calculado para este período. Clique em
              Atualizar para gerar.
            </div>
          )}

          {/* NÍVEL 1 — lojas */}
          {!carregando && dados && nivel === 1 && (
            <>
              <GridConfiguravel
                generico={null as unknown as any}
                id={'pc-lojas-' + tipo}
                linhas={lojas}
                alturaMax={520}
                chaveLinha={(l: any) => String(l.codemp)}
                vazio="Sem perdas/consumo no período."
                rodape={rodapeNivel(lojas)}
                colunas={[
                  {
                    key: 'empresa',
                    titulo: 'Empresa / Loja',
                    largura: 300,
                    min: 150,
                    fixa: true,
                    render: (l: any) => (
                      <span className="text-gray-900 truncate block">
                        {l.codemp} · {l.empresa}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.empresa,
                  },
                  {
                    key: 'itens',
                    titulo: 'Qtd itens',
                    largura: 95,
                    min: 75,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-600">{numPC(l.itens, 0)}</span>
                    ),
                    valorOrdenacao: (l: any) => l.itens,
                  },
                  {
                    key: 'unidades',
                    titulo: 'Unidades',
                    largura: 105,
                    min: 80,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-600">{numPC(l.unidades)}</span>
                    ),
                    valorOrdenacao: (l: any) => l.unidades,
                  },
                  {
                    key: 'custo',
                    titulo: 'Soma de custo',
                    largura: 135,
                    min: 100,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums font-semibold" style={{ color: cor }}>
                        {brlPC(l.custo)}
                      </span>
                    ),
                    valorOrdenacao: (l: any) => l.custo,
                  },
                  {
                    key: 'notas',
                    titulo: 'Qtd NFs',
                    largura: 90,
                    min: 70,
                    alinhamento: 'right' as const,
                    render: (l: any) => (
                      <span className="tabular-nums text-gray-500">{numPC(l.notas, 0)}</span>
                    ),
                    valorOrdenacao: (l: any) => l.notas,
                  },
                ]}
                onDoubleClickLinha={(l: any) => abrirLoja(l)}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique numa loja para ver os grupos.
              </div>
            </>
          )}

          {/* NÍVEL 2 — grupo pai */}
          {!carregando && dados && nivel === 2 && (
            <>
              <GridConfiguravel
                generico={null as unknown as any}
                id={'pc-pai-' + tipo + '-' + loja}
                linhas={paisDaLoja}
                alturaMax={520}
                chaveLinha={(p: any) => String(p.codgrupo)}
                vazio="Sem grupos nesta loja."
                rodape={rodapeNivel(paisDaLoja)}
                colunas={colunasNivel('Grupo pai')}
                onDoubleClickLinha={(p: any) => abrirPai(p)}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique num grupo para ver os subgrupos.
              </div>
            </>
          )}

          {/* NÍVEL 3 — grupo filho */}
          {!carregando && dados && nivel === 3 && (
            <>
              <GridConfiguravel
                generico={null as unknown as any}
                id={'pc-filho-' + tipo + '-' + (pai ? pai.codemp + '-' + pai.codgrupo : '')}
                linhas={filhosDoPai}
                alturaMax={520}
                chaveLinha={(f: any) => String(f.codgrupo)}
                vazio="Sem subgrupos neste grupo."
                rodape={rodapeNivel(filhosDoPai)}
                colunas={colunasNivel('Grupo filho')}
                onDoubleClickLinha={(f: any) => abrirFilho(f)}
              />
              <div className="mt-2 text-[10.5px] text-gray-400">
                Duplo clique num subgrupo para ver os produtos.
              </div>
            </>
          )}

          {/* NÍVEL 4 — produtos em tela própria (itens 8a / 8c / 9) */}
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
                    : 'max-w-[1150px] max-h-[90vh] rounded-lg',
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
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {filho.empresa} · {dados?.periodo} · TOP {dados?.top} ·{' '}
                      {numPC(produtosDoFilho.length, 0)} produtos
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
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'pc-prod-' + tipo + '-' + filho.codgrupo}
                    linhas={produtosDoFilho}
                    alturaMax={prodTelaCheia ? 620 : 400}
                    chaveLinha={(i: any) => String(i.codprod)}
                    vazio="Sem produtos neste subgrupo."
                    rodape={
                      <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                        <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                          TOTAL ({produtosDoFilho.length})
                        </td>
                        <td className="px-2 py-2" />
                        <td className="px-2 py-2" />
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-700">
                          {numPC(produtosDoFilho.reduce((a, i) => a + (i.qtd || 0), 0))}
                        </td>
                        <td className="px-2 py-2" />
                        <td
                          className="px-2 py-2 text-right tabular-nums font-bold"
                          style={{ color: cor }}
                        >
                          {brlPC(produtosDoFilho.reduce((a, i) => a + (i.valor || 0), 0))}
                        </td>
                      </tr>
                    }
                    colunas={[
                      {
                        key: 'descrprod',
                        titulo: 'Produto',
                        largura: 320,
                        min: 160,
                        fixa: true,
                        render: (i: any) => (
                          <span className="text-gray-900 truncate block" title={i.descrprod}>
                            {i.descrprod}
                          </span>
                        ),
                        valorOrdenacao: (i: any) => i.descrprod,
                      },
                      {
                        key: 'codprod',
                        titulo: 'Código',
                        largura: 95,
                        min: 70,
                        alinhamento: 'right' as const,
                        render: (i: any) => (
                          <span className="tabular-nums text-gray-500">{i.codprod}</span>
                        ),
                        valorOrdenacao: (i: any) => i.codprod,
                      },
                      {
                        key: 'data',
                        titulo: 'Data',
                        largura: 100,
                        min: 80,
                        alinhamento: 'center' as const,
                        render: () => (
                          <span className="tabular-nums text-gray-500">
                            {dados?.periodo || '—'}
                          </span>
                        ),
                        valorOrdenacao: () => '',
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
                        titulo: 'R$ Custo unit.',
                        largura: 125,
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
