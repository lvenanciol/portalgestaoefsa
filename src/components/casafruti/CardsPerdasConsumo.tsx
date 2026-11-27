import { useEffect, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  AlertTriangle as TriangleAlert,
  CupSoda,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  ArrowLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'

/**
 * CARDS "PERDAS" e "CONSUMO" — CASAFRUTI (27/11/2026)
 *
 * Pedido do dono:
 *   "Criar card adicional ainda exclusivo para exibir PERDAS por meio da
 *    CODTIPOPER = 1111"
 *   "Criar card adicional ainda exclusivo para exibir CONSUMO por meio da
 *    CODTIPOPER = 1109"
 *
 * Por que cards SEPARADOS: perda e consumo são saídas que não passam por
 * venda. Misturá-las com faturamento esconderia quanto a operação perde por
 * descarte e quanto consome internamente — que são custos com dono e ação
 * próprios.
 *
 * Fonte: TGFCAB + TGFITE + TGFCUS (Sankhya nativo). Valor = custo
 * (QTDNEG × CUSMED), porque nesses TOPs não há margem.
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
  if (abs >= 1_000_000)
    return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} Mi`
  if (abs >= 1_000)
    return `R$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return brl(v)
}

function CardResumo({
  tipo,
  dados,
  onAbrir,
}: {
  tipo: 'perda' | 'consumo'
  dados: BlocoPC | null
  onAbrir: () => void
}) {
  const ehPerda = tipo === 'perda'
  const Icon = ehPerda ? TriangleAlert : CupSoda
  const cor = ehPerda ? '#b91c1c' : '#b45309'
  const titulo = ehPerda ? 'Perdas' : 'Consumo'
  const descTop = ehPerda ? '1111 · NF PERDA/DESCARTE' : '1109 · NF CONSUMO'

  return (
    <button
      type="button"
      onClick={onAbrir}
      className="w-full text-left bg-white rounded-xl border p-4 hover:shadow-md transition-shadow"
      style={{ borderColor: '#e5e7eb' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <span
            className="inline-flex items-center justify-center h-9 w-9 rounded-lg shrink-0"
            style={{ background: cor + '18', color: cor }}
          >
            <Icon className="h-4.5 w-4.5" />
          </span>
          <div>
            <div className="text-[13px] font-bold text-gray-900">{titulo}</div>
            <div className="text-[10px] text-gray-500">{descTop}</div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <div className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500">
            Valor no mês
          </div>
          <div className="text-[16px] font-bold tabular-nums" style={{ color: cor }}>
            {brlMil(dados?.total_valor)}
          </div>
        </div>
        {dados?.variacao_aa !== null && dados?.variacao_aa !== undefined && (
          <span
            className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold tabular-nums"
            style={{ color: dados.variacao_aa >= 0 ? '#b91c1c' : '#047857' }}
            title={ehPerda ? 'Aumento de perda é ruim' : 'Aumento de consumo é ruim'}
          >
            {dados.variacao_aa >= 0 ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {dados.variacao_aa >= 0 ? '+' : ''}
            {dados.variacao_aa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% A.A.
          </span>
        )}
      </div>

      <div className="mt-2 flex items-center gap-3 text-[10px] text-gray-500">
        <span className="tabular-nums">{num(dados?.total_qtd, 0)} un/kg</span>
        <span className="text-gray-300">|</span>
        <span className="tabular-nums">{num(dados?.total_notas, 0)} notas</span>
        <span className="text-gray-300">|</span>
        <span className="tabular-nums">{(dados?.empresas || []).length} empresas</span>
      </div>

      <div className="mt-1.5 text-[10px] text-gray-400">
        Clique para ver o detalhe por produto e por empresa
      </div>
    </button>
  )
}

export function CardsPerdasConsumo({ ano, mes }: { ano: number; mes: number }) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [perdas, setPerdas] = useState<BlocoPC | null>(null)
  const [consumo, setConsumo] = useState<BlocoPC | null>(null)
  const [aberto, setAberto] = useState<'perda' | 'consumo' | null>(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const r = (await pb.send(`/backend/v1/casafruti/perdas-consumo?ano=${ano}&mes=${mes}`, {
          method: 'GET',
        })) as any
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

  if (carregando)
    return (
      <>
        {[0, 1].map((i) => (
          <div
            key={i}
            className="bg-white rounded-xl border p-4"
            style={{ borderColor: '#e5e7eb' }}
          >
            <div className="flex items-center gap-2 text-gray-500 text-[11.5px]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Calculando…
            </div>
          </div>
        ))}
      </>
    )

  if (erro)
    return (
      <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
        <div className="flex items-start gap-2 text-[12px] text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>Perdas/Consumo: {erro}</span>
        </div>
      </div>
    )

  return (
    <>
      <CardResumo tipo="perda" dados={perdas} onAbrir={() => setAberto('perda')} />
      <CardResumo tipo="consumo" dados={consumo} onAbrir={() => setAberto('consumo')} />

      {aberto && <DetalhePC tipo={aberto} ano={ano} mes={mes} onFechar={() => setAberto(null)} />}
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
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <span style={{ color: cor }}>
                  {ehPerda ? (
                    <TriangleAlert className="h-4 w-4" />
                  ) : (
                    <CupSoda className="h-4 w-4" />
                  )}
                </span>
                {titulo} — Casafruti
              </h3>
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
              <span>
                <span className="text-gray-600">Valor: </span>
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
                  <span className="text-gray-400 font-normal">
                    {' '}
                    (R$ {brlMil(resumo.total_valor_aa)})
                  </span>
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
