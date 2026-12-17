import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, X, CupSoda, ArrowLeft, Search } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { DrilldownModal, type TrilhaItem } from '@/components/common/DrilldownModal'
import { BarraProgresso } from '@/components/common/BarraProgresso'
import { useRotuloCard } from '@/components/casafruti/useRotuloCard'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { cn } from '@/lib/utils'

/**
 * CARDS "PERDAS" (CODTIPOPER 1111) e "CONSUMO" (1109) — CASAFRUTI
 * Fonte: TGFCAB + TGFITE + TGFCUS (Sankhya nativo, sem AD_*).
 * Valor = QTDNEG × custo médio, porque nesses TOPs não há margem.
 */

interface BlocoPC {
  empresas: any[]
  total_qtd: number
  total_valor: number
  total_notas: number
  total_valor_aa: number
  variacao_aa: number | null
  total_valor_ma?: number | null
  variacao_ma?: number | null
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

const reqPC = new Map<string, Promise<any>>()
function buscarPC(ano: number, mes: number): Promise<any> {
  const k = ano + '-' + mes
  const ex = reqPC.get(k)
  if (ex) return ex
  const p = pb
    .send(`/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}`, { method: 'GET' })
    .catch((e) => {
      reqPC.delete(k)
      throw e
    })
  reqPC.set(k, p)
  return p
}

const cacheDet = new Map<string, Promise<any>>()
function buscarDetalhe(ano: number, mes: number, tipo: string, extra = ''): Promise<any> {
  const k = `${ano}-${mes}-${tipo}-${extra}`
  const ex = cacheDet.get(k)
  if (ex) return ex
  const url = `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${tipo}${extra}`
  const p = pb.send(url, { method: 'GET' }).catch((e) => {
    cacheDet.delete(k)
    throw e
  })
  cacheDet.set(k, p)
  return p
}

/**
 * ITEM 4 — 18/12/2026: o titulo passa a vir do mapa de rotulos do editor.
 * Antes era `titulo="Perdas"` fixo, e renomear no "Editar colunas" nao mudava
 * nada na tela — o que o dono relatou como "nao salva".
 */
const CHAVE_CARDS = 'casafruti-todos-cards'

function usePerdasConsumo(ano: number, mes: number) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [perdas, setPerdas] = useState<BlocoPC | null>(null)
  const [consumo, setConsumo] = useState<BlocoPC | null>(null)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarPC(ano, mes)
      .then((r: any) => {
        if (!vivo) return
        setPerdas(r?.perdas || null)
        setConsumo(r?.consumo || null)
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
  }, [ano, mes])

  return { carregando, erro, perdas, consumo }
}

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
        className="w-full bg-white rounded-xl border p-2.5 h-full min-h-[128px] flex flex-col justify-center"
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
      className="w-full text-left bg-white rounded-xl border p-2.5 h-full min-h-[128px] flex flex-col hover:shadow-md transition-shadow disabled:opacity-60"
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
          <div className="text-[13px] font-bold tabular-nums leading-tight" style={{ color: cor }}>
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
  const nome = useRotuloCard(CHAVE_CARDS)
  return (
    <>
      <CardBase
        titulo={nome('perdas', 'Perdas')}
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
  const nome = useRotuloCard(CHAVE_CARDS)
  return (
    <>
      <CardBase
        titulo={nome('consumo', 'Consumo')}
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
 * DETALHE — 4 NÍVEIS: loja → grupo pai → grupo filho → produtos.
 * A busca global está no GridConfiguravel (vale em todos os níveis).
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
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)
  const [loja, setLoja] = useState<number | null>(null)
  const [pai, setPai] = useState<any>(null)
  const [filho, setFilho] = useState<any>(null)
  const [produtos, setProdutos] = useState<any[]>([])
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [buscaProd, setBuscaProd] = useState('')

  const ehPerda = tipo === 'perda'
  const cor = ehPerda ? '#b91c1c' : '#b45309'
  const titulo = ehPerda ? 'Perdas' : 'Consumo'

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarDetalhe(ano, mes, tipo)
      .then((r: any) => {
        if (vivo) setDados(r)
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
  }, [ano, mes, tipo])

  useEffect(() => {
    if (!filho) {
      setProdutos([])
      return
    }
    let vivo = true
    setCarregandoProd(true)
    const extra = `&grupo=${encodeURIComponent(String(filho.grupo || ''))}&empresa=${filho.codemp}`
    buscarDetalhe(ano, mes, tipo, extra)
      .then((r: any) => {
        if (vivo) setProdutos(r?.itens || [])
      })
      .catch(() => {
        if (vivo) setProdutos([])
      })
      .finally(() => {
        if (vivo) setCarregandoProd(false)
      })
    return () => {
      vivo = false
    }
  }, [filho, ano, mes, tipo])

  const arvore = dados?.arvore || {}
  const lojas: any[] = arvore.lojas || []
  const pais: any[] = arvore.grupos_pai || []

  const nivel = filho ? 4 : pai ? 3 : loja !== null ? 2 : 1
  const lista =
    nivel === 1
      ? lojas
      : nivel === 2
        ? pais.filter((p) => p.codemp === loja)
        : nivel === 3
          ? pai?.filhos || []
          : []

  const recorte =
    filho || pai || (loja !== null ? lojas.find((l) => l.codemp === loja) : null) || null

  const listaProd = produtos.filter((i) =>
    buscaProd
      ? (String(i.codprod) + ' ' + String(i.descrprod || ''))
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .includes(
            buscaProd
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, ''),
          )
      : true,
  )

  /**
   * CÓDIGO EM COLUNA PRÓPRIA NO NÍVEL 1 — 02/12/2026
   * ===============================================
   * PEDIDO 3b (Perdas) e 4b (Consumo): "ao abrir nível 1 Empresa / Loja,
   * separar em coluna exclusiva o código da empresa/loja do nome".
   *
   * Antes vinha concatenado: `${o.codemp} · ${o.empresa}` numa célula só, o
   * que impedia ordenar ou buscar pelo código.
   */
  const colunasNivel: ColunaGrid<any>[] = [
    ...(nivel === 1
      ? [
          {
            key: 'codemp',
            titulo: 'Código',
            largura: 80,
            min: 62,
            fixa: true,
            alinhamento: 'right' as const,
            render: (o: any) => (
              <span className="tabular-nums text-[11px] text-gray-500 font-medium">{o.codemp}</span>
            ),
            valorOrdenacao: (o: any) => o.codemp || 0,
          },
        ]
      : []),
    {
      key: 'nome',
      titulo:
        nivel === 1 ? 'Empresa / Loja' : nivel === 2 ? 'Descrição do Grupo pai' : 'Grupo filho',
      largura: 300,
      min: 140,
      fixa: nivel !== 1,
      render: (o: any) => (
        <span className="text-gray-900 truncate block">
          {o.grupo ? String(o.grupo) : String(o.empresa || '')}
        </span>
      ),
      valorOrdenacao: (o: any) => (o.grupo ? String(o.grupo) : String(o.empresa || '')),
    },
    {
      key: 'notas',
      titulo: 'Qtd NFs',
      largura: 92,
      min: 70,
      alinhamento: 'right',
      render: (o: any) => <span className="tabular-nums text-gray-500">{num(o.notas, 0)}</span>,
      valorOrdenacao: (o: any) => o.notas || 0,
    },
    {
      key: 'itens',
      titulo: 'Qtd itens',
      largura: 92,
      min: 70,
      alinhamento: 'right',
      render: (o: any) => <span className="tabular-nums text-gray-600">{num(o.itens, 0)}</span>,
      valorOrdenacao: (o: any) => o.itens || 0,
    },
    {
      key: 'unidades',
      titulo: 'Soma de unidades',
      largura: 130,
      min: 90,
      alinhamento: 'right',
      render: (o: any) => <span className="tabular-nums text-gray-600">{num(o.unidades, 2)}</span>,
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
          {brl(o.custo)}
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
          <span className="tabular-nums font-semibold">
            {Number(o.perc_perda).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
          </span>
        ),
      valorOrdenacao: (o: any) => o.perc_perda || 0,
    },
  ]

  const colunasProd: ColunaGrid<any>[] = [
    {
      key: 'codprod',
      titulo: 'Código',
      largura: 85,
      min: 65,
      fixa: true,
      alinhamento: 'right',
      render: (i: any) => (
        <span className="tabular-nums text-gray-600 font-medium">{i.codprod}</span>
      ),
      valorOrdenacao: (i: any) => i.codprod,
    },
    {
      key: 'descrprod',
      titulo: 'Descrição do produto',
      largura: 340,
      min: 160,
      render: (i: any) => (
        <span className="text-gray-900 truncate block" title={i.descrprod}>
          {i.descrprod}
        </span>
      ),
      valorOrdenacao: (i: any) => i.descrprod || '',
    },
    {
      key: 'data',
      titulo: 'Data da NF',
      largura: 118,
      min: 95,
      alinhamento: 'center',
      render: (i: any) => {
        const a = i.data_ini || ''
        const b = i.data_fim || ''
        if (!a && !b) return <span className="text-gray-300">—</span>
        return <span className="tabular-nums text-gray-600">{!b || a === b ? a : `${a}–${b}`}</span>
      },
      valorOrdenacao: (i: any) => i.data_ini || '',
    },
    {
      key: 'qtd',
      titulo: 'Qtd do item',
      largura: 110,
      min: 85,
      alinhamento: 'right',
      render: (i: any) => <span className="tabular-nums text-gray-700">{num(i.qtd, 2)}</span>,
      valorOrdenacao: (i: any) => i.qtd || 0,
    },
    {
      key: 'custo_unit',
      titulo: 'R$ Custo unitário',
      largura: 130,
      min: 95,
      alinhamento: 'right',
      render: (i: any) => <span className="tabular-nums text-gray-600">{brl(i.custo_unit)}</span>,
      valorOrdenacao: (i: any) => i.custo_unit || 0,
    },
    {
      key: 'valor',
      titulo: 'R$ Custo total',
      largura: 135,
      min: 100,
      alinhamento: 'right',
      render: (i: any) => (
        <span className="tabular-nums font-semibold" style={{ color: cor }}>
          {brl(i.valor)}
        </span>
      ),
      valorOrdenacao: (i: any) => i.valor || 0,
    },
    {
      key: 'nf_unit',
      titulo: 'R$ NF unitário',
      largura: 125,
      min: 95,
      alinhamento: 'right',
      render: (i: any) => <span className="tabular-nums text-gray-500">{brl(i.nf_unit)}</span>,
      valorOrdenacao: (i: any) => i.nf_unit || 0,
    },
    {
      key: 'nf_valor',
      titulo: 'R$ NF',
      largura: 130,
      min: 100,
      alinhamento: 'right',
      render: (i: any) => <span className="tabular-nums text-gray-700">{brl(i.nf_valor)}</span>,
      valorOrdenacao: (i: any) => i.nf_valor || 0,
    },
    {
      key: 'cmv_pct',
      titulo: '% CMV',
      largura: 95,
      min: 75,
      alinhamento: 'right',
      render: (i: any) =>
        i.cmv_pct === null || i.cmv_pct === undefined ? (
          <span className="text-gray-300">—</span>
        ) : (
          <span className="tabular-nums font-semibold">
            {Number(i.cmv_pct).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
          </span>
        ),
      valorOrdenacao: (i: any) => i.cmv_pct || 0,
    },
  ]

  const rodapeNivel = (() => {
    const t = lista.reduce(
      (a: any, o: any) => ({
        itens: a.itens + (o.itens || 0),
        unidades: a.unidades + (o.unidades || 0),
        custo: a.custo + (o.custo || 0),
        notas: a.notas + (o.notas || 0),
        cmv: a.cmv + (o.cmv_base || 0),
      }),
      { itens: 0, unidades: 0, custo: 0, notas: 0, cmv: 0 },
    )
    return {
      nome: `TOTAL (${lista.length})`,
      notas: num(t.notas, 0),
      itens: num(t.itens, 0),
      unidades: num(t.unidades, 2),
      custo: brl(t.custo),
      perc_perda: t.cmv ? `${((t.custo / t.cmv) * 100).toFixed(2)}%` : '—',
    }
  })()

  const somaProd = (campo: string) => listaProd.reduce((a, i) => a + (Number(i[campo]) || 0), 0)
  const qtdTot = somaProd('qtd')

  /**
   * TRILHA — item 0c do dono (01/12/2026)
   */
  const trilha: TrilhaItem[] = [
    {
      label: 'Lojas',
      onClick:
        nivel > 1
          ? () => {
              setLoja(null)
              setPai(null)
              setFilho(null)
            }
          : undefined,
    },
  ]
  if (loja !== null && nivel >= 2) {
    const nomeLoja = lojas.find((l) => l.codemp === loja)?.empresa || ''
    trilha.push({
      label: nomeLoja,
      onClick:
        nivel > 2
          ? () => {
              setPai(null)
              setFilho(null)
            }
          : undefined,
    })
  }
  if (pai && nivel >= 3) {
    trilha.push({
      label: pai.grupo,
      onClick: nivel > 3 ? () => setFilho(null) : undefined,
    })
  }
  if (filho && nivel >= 4) {
    trilha.push({ label: filho.grupo })
  }

  /** sobe um nível — usado pelo botão "Voltar" e pelo Esc */
  const voltar = () => {
    if (nivel === 4) setFilho(null)
    else if (nivel === 3) setPai(null)
    else if (nivel === 2) setLoja(null)
    else onFechar()
  }

  return (
    <DrilldownModal
      titulo={`${titulo} — Casafruti`}
      subtitulo={`CODTIPOPER ${dados?.top || (ehPerda ? '1111' : '1109')} · ${dados?.periodo || ''}`}
      trilha={trilha}
      onVoltar={nivel > 1 ? voltar : undefined}
      onFechar={onFechar}
      carregando={carregando}
      /**
       * NUVEM DE PALAVRAS — item 2.0 (02/12/2026)
       * Palavras vindas das linhas já carregadas; sem consulta extra, para a
       * nuvem aparecer DURANTE a carga e não depois dela.
       */
      nuvemUrl={`/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${ehPerda ? 'perdas' : 'consumo'}`}
      nuvemCampo="grupo"
      /**
       * NUVEM POR VALOR — item K2 (04/12/2026)
       * O tamanho do hexágono é proporcional ao valor de perda/consumo do
       * grupo no mês.
       */
      nuvemPalavras={(lista as any[])
        .map((l: any) => ({
          texto: String(l?.grupo || l?.empresa || l?.produto || ''),
          valor: Number(l?.valor ?? l?.mes ?? l?.custo ?? l?.total ?? 0),
        }))
        .filter((p) => p.texto)}
      nuvemRotulo={`${ehPerda ? 'Perdas' : 'Consumo'} · grupos em carregamento`}
      rotuloCarregando={`Calculando ${titulo.toLowerCase()}…`}
      erro={erro}
      rodape={
        <>
          Fonte: TGFCAB + TGFITE + TGFCUS · Valor = QTDNEG × custo médio · TOP{' '}
          {ehPerda ? '1111' : '1109'}
        </>
      }
    >
      <div>
        {!carregando && recorte && (
          <div className="mb-2 text-[11px] text-gray-600">
            Itens: <strong>{num(recorte.itens, 0)}</strong> · Unidades:{' '}
            <strong>{num(recorte.unidades, 2)}</strong> · Custo:{' '}
            <strong style={{ color: cor }}>{brl(recorte.custo)}</strong> · % Perda:{' '}
            <strong>
              {recorte.perc_perda === null || recorte.perc_perda === undefined
                ? '—'
                : `${Number(recorte.perc_perda).toFixed(2)}%`}
            </strong>
          </div>
        )}

        <div className="flex-1 overflow-auto p-3">
          {carregando && (
            <div className="py-3">
              {/* item 2.0 — nuvem de palavras durante a carga */}
              <NuvemCarregando
                ativo={carregando}
                fonte={{
                  url: `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${ehPerda ? 'perdas' : 'consumo'}`,
                  campo: 'grupo',
                  rotulo: ehPerda ? 'Grupos de produtos · Perdas' : 'Grupos de produtos · Consumo',
                }}
              />
              <div className="flex items-center gap-2 text-[11px] text-gray-600 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Calculando {titulo.toLowerCase()}…
              </div>
            </div>
          )}
          {erro && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erro}
            </div>
          )}

          {!carregando && !filho && (
            <GridConfiguravel
              generico={null as unknown as any}
              id={'pc-niv-' + tipo + '-' + nivel}
              colunas={colunasNivel}
              linhas={lista}
              alturaMax={Math.max(420, window.innerHeight - 260)}
              chaveLinha={(o: any, i: number) =>
                String(o.codemp ?? '') + '-' + String(o.codgrupo ?? '') + '-' + i
              }
              vazio="Nenhum registro neste nível."
              onDoubleClickLinha={(o: any) => {
                if (nivel === 1) {
                  setLoja(o.codemp)
                  setPai(null)
                  setFilho(null)
                } else if (nivel === 2) {
                  setPai(o)
                  setFilho(null)
                } else {
                  setFilho(o)
                  setBuscaProd('')
                }
              }}
              rodapePorColuna={rodapeNivel}
            />
          )}

          {!carregando && filho && (
            <>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[11.5px] font-semibold text-gray-800">
                  Produtos · {filho.grupo}
                </span>
                <div className="flex-1 max-w-[280px] ml-2">
                  <BarraProgresso
                    ativo={carregandoProd}
                    rotulo="Carregando produtos do subgrupo"
                    estimativaMs={40000}
                    detalhe={false}
                  />
                </div>
                <span className="text-[10.5px] text-gray-500">
                  {num(listaProd.length, 0)} itens
                </span>
                <div className="relative ml-auto">
                  <Search className="h-3 w-3 absolute left-2 top-2 text-gray-400" />
                  <input
                    value={buscaProd}
                    onChange={(e) => setBuscaProd(e.target.value)}
                    placeholder="Buscar produto…"
                    className="h-7 pl-6 pr-2 rounded border text-[11px] w-52"
                    style={{ borderColor: '#d1d5db' }}
                  />
                </div>
              </div>
              <GridConfiguravel
                generico={null as unknown as any}
                id={'pc-prod-' + tipo + '-' + filho.codgrupo}
                colunas={colunasProd}
                linhas={listaProd}
                alturaMax={Math.max(380, window.innerHeight - 300)}
                chaveLinha={(i: any) => String(i.codprod)}
                vazio="Sem produtos neste subgrupo."
                rodapePorColuna={{
                  codprod: `TOTAL (${listaProd.length})`,
                  descrprod: '',
                  data: '',
                  qtd: num(qtdTot, 2),
                  custo_unit: qtdTot ? brl(somaProd('valor') / qtdTot) : '—',
                  valor: brl(somaProd('valor')),
                  nf_unit: qtdTot ? brl(somaProd('nf_valor') / qtdTot) : '—',
                  nf_valor: brl(somaProd('nf_valor')),
                  cmv_pct: somaProd('nf_valor')
                    ? `${((somaProd('valor') / somaProd('nf_valor')) * 100).toFixed(2)}%`
                    : '—',
                }}
              />
            </>
          )}
        </div>
      </div>
    </DrilldownModal>
  )
}
