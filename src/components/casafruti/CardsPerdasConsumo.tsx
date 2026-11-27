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
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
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
 * BUSCA COMPARTILHADA (27/11/2026)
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

      <div className="flex items-center gap-1 mt-0.5 text-[8.5px] min-h-[11px] flex-wrap">
        {dados?.variacao_aa !== null && dados?.variacao_aa !== undefined && (
          <span
            className="inline-flex items-center gap-0.5 font-semibold tabular-nums shrink-0"
            style={{ color: dados.variacao_aa >= 0 ? '#b91c1c' : '#047857' }}
            title={ehPerda ? 'Aumento de perda é ruim' : 'Aumento de consumo é ruim'}
          >
            {dados.variacao_aa >= 0 ? (
              <ArrowUpRight className="h-2.5 w-2.5" />
            ) : (
              <ArrowDownRight className="h-2.5 w-2.5" />
            )}
            {dados.variacao_aa >= 0 ? '+' : ''}
            {dados.variacao_aa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
          </span>
        )}
        <span className="text-gray-400 tabular-nums truncate">
          {num(dados?.total_notas, 0)} notas
        </span>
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
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)
  const [busca, setBusca] = useState('')
  const [filtroEmp, setFiltroEmp] = useState('')

  const ehPerda = tipo === 'perda'
  const cor = ehPerda ? '#b91c1c' : '#b45309'
  const titulo = ehPerda ? 'Perdas' : 'Consumo'

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await pb.send(
          `/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}&tipo=${tipo}`,
          { method: 'GET' },
        )) as any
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
  }, [ano, mes, tipo])

  const itens: ItemPC[] = dados?.itens || []
  const visiveis = itens
    .filter((i) => (filtroEmp ? String(i.codemp) === filtroEmp : true))
    .filter((i) =>
      busca
        ? String(i.descrprod || '')
            .toLowerCase()
            .includes(busca.toLowerCase())
        : true,
    )

  const resumo = dados?.resumo || null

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

          {resumo && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
              <span className="text-gray-600">
                Valor:{' '}
                <strong className="tabular-nums" style={{ color: cor }}>
                  {brl(resumo.total_valor)}
                </strong>
              </span>
              <span className="text-gray-600">
                Quantidade: <strong className="tabular-nums">{num(resumo.total_qtd)}</strong>
              </span>
              <span className="text-gray-600">
                Notas: <strong className="tabular-nums">{num(resumo.total_notas)}</strong>
              </span>
              <span className="text-gray-600">
                Produtos: <strong className="tabular-nums">{num(resumo.itens)}</strong>
              </span>
              {resumo.variacao_aa !== null && resumo.variacao_aa !== undefined && (
                <span
                  className="tabular-nums font-semibold"
                  style={{ color: resumo.variacao_aa >= 0 ? '#b91c1c' : '#047857' }}
                >
                  {resumo.variacao_aa >= 0 ? '+' : ''}
                  {resumo.variacao_aa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% A.A.
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto p-3">
          {carregando && (
            <div className="flex items-center gap-2 py-12 justify-center text-[12px] text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando…
            </div>
          )}

          {erro && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {erro}
            </div>
          )}

          {!carregando && dados && (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-2">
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
                  value={filtroEmp}
                  onChange={(e) => setFiltroEmp(e.target.value)}
                  className="h-7 px-2 rounded border text-[11px]"
                  style={{ borderColor: '#d1d5db' }}
                >
                  <option value="">Todas as empresas</option>
                  {(resumo?.por_empresa || []).map((e: EmpPC) => (
                    <option key={e.codemp} value={String(e.codemp)}>
                      {e.empresa}
                    </option>
                  ))}
                </select>
                <span className="text-[10.5px] text-gray-500 tabular-nums">
                  {num(visiveis.length, 0)} produtos
                </span>
                <span className="ml-auto text-[10.5px] text-gray-500 tabular-nums">
                  {brl(visiveis.reduce((a, i) => a + (i.valor || 0), 0))} filtrado
                </span>
              </div>

              <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                <thead className="sticky top-0 bg-gray-50">
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <th
                      className="text-left px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '6%' }}
                    >
                      Emp
                    </th>
                    <th
                      className="text-left px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '6%' }}
                    >
                      Cód
                    </th>
                    <th
                      className="text-left px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '40%' }}
                    >
                      Produto
                    </th>
                    <th
                      className="text-right px-1 py-1.5 font-semibold text-gray-600"
                      style={{ width: '10%' }}
                    >
                      Qtd
                    </th>
                    <th
                      className="text-right px-1 py-1.5 font-semibold text-gray-600"
                      style={{ width: '10%' }}
                    >
                      Custo un.
                    </th>
                    <th
                      className="text-right px-1 py-1.5 font-semibold text-gray-600"
                      style={{ width: '8%' }}
                    >
                      Notas
                    </th>
                    <th
                      className="text-right px-2 py-1.5 font-semibold text-gray-600"
                      style={{ width: '13%' }}
                    >
                      Valor
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.slice(0, 600).map((i, idx) => (
                    <tr
                      key={i.codemp + '-' + i.codprod + '-' + idx}
                      style={{ borderBottom: '1px solid #f9fafb' }}
                    >
                      <td className="px-2 py-1 text-gray-500 tabular-nums">{i.codemp}</td>
                      <td className="px-2 py-1 text-gray-500 tabular-nums">{i.codprod}</td>
                      <td className="px-2 py-1 text-gray-900 truncate" title={i.descrprod}>
                        {i.descrprod}
                      </td>
                      <td className="px-1 py-1 text-right tabular-nums text-gray-700">
                        {num(i.qtd)}
                      </td>
                      <td className="px-1 py-1 text-right tabular-nums text-gray-600">
                        {brl(i.custo_unit)}
                      </td>
                      <td className="px-1 py-1 text-right tabular-nums text-gray-500">{i.notas}</td>
                      <td
                        className="px-2 py-1 text-right tabular-nums font-semibold"
                        style={{ color: cor }}
                      >
                        {brl(i.valor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visiveis.length > 600 && (
                <div className="text-[10px] text-gray-400 py-2 text-center">
                  Mostrando 600 de {num(visiveis.length, 0)} — refine a busca.
                </div>
              )}
            </>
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
