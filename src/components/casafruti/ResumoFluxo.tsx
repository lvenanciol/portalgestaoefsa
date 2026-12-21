import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * TELA RESUMO DO FLUXO DE CAIXA — TAREFA CASHFLOW e, 21/12/2026.
 * ============================================================
 * O DONO:
 *   "inclua tela 'resumo' que deve ser aberta ao clicar no botao 'resumo' que
 *    ficara a esquerda do botao 'coluna' e que deve listar como N1 mes e
 *    colunas dos tipos da tela fluxo de caixa, ou seja, 'todos', 'CMV',
 *    'Despesas', 'Receitas' e 'Capex' agrupadas por mes com seus valores e,
 *    ao clicar na celula (tipo x mes x valor), deve-se abrir tela com
 *    fornecedores/parceiros do tipo clicado agrupados, exibindo colunas: mes,
 *    parceiro, valor agrupado ... ordem em descendente de valor"
 *
 * DOIS NIVEIS:
 *   N1  mes x tipo   -> clique numa celula abre o N2
 *   N2  parceiros do tipo naquele mes, do maior valor para o menor
 *
 * REGUA: a mesma do card (esta na rota, nao aqui). A tela so desenha.
 *
 * ATENCAO MEDIDA: CAPEX esta DENTRO de DESPESAS nesta regua — medido em
 * dez/2026, CAPEX R$ 407.687,59 e subconjunto dos R$ 7.566.754,39 de despesa.
 * Por isso "Todos" = CMV + Despesas. Somar Capex de novo contaria o mesmo
 * titulo duas vezes. A tela diz isso em nota, para ninguem achar que falta
 * dinheiro na conta.
 */

type TipoResumo = 'todos' | 'cmv' | 'despesas' | 'receitas' | 'capex'

interface MesResumo {
  mes: string
  rotulo: string
  todos: number
  cmv: number
  despesas: number
  receitas: number
  capex: number
}

interface ParceiroResumo {
  codparc: number | null
  parceiro: string
  valor: number
  qtd: number
}

const TIPOS: { id: TipoResumo; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'cmv', rotulo: 'CMV' },
  { id: 'despesas', rotulo: 'Despesas' },
  { id: 'receitas', rotulo: 'Receitas' },
  { id: 'capex', rotulo: 'Capex' },
]

/** as 5 colunas de tipo, na ordem que o dono listou */
const COLUNAS_TIPO: TipoResumo[] = ['todos', 'cmv', 'despesas', 'receitas', 'capex']

const brl = (v: number | null | undefined) =>
  v === null || v === undefined
    ? '—'
    : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)

const brlCurto = (v: number | null | undefined) => {
  const n = Number(v) || 0
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return (n / 1_000_000).toFixed(2).replace('.', ',') + ' Mi'
  if (abs >= 1_000) return (n / 1_000).toFixed(0) + ' mil'
  return brl(n)
}

function token(): string {
  const t = (pb as any)?.authStore?.token
  return t || ''
}

async function pegar(url: string): Promise<any> {
  const base = (pb as any).baseURL || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 170000)
  try {
    const res = await fetch(base + url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: token() ? { Authorization: token() } : undefined,
    })
    clearTimeout(timer)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.json()
  } catch (e) {
    clearTimeout(timer)
    throw e
  }
}

export function ResumoFluxo({
  ano,
  mes,
  emp,
  campo,
  onFechar,
}: {
  ano: number
  mes: number
  emp: number | null
  /** 'data' = negociacao; qualquer outro = vencimento */
  campo: 'venc' | 'data'
  onFechar: () => void
}) {
  const [meses, setMeses] = useState<MesResumo[]>([])
  const [rodape, setRodape] = useState<any>(null)
  const [nota, setNota] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  /** N2 — parceiros do tipo no mes clicado */
  const [drill, setDrill] = useState<{ tipo: TipoResumo; mes: string } | null>(null)
  const [parceiros, setParceiros] = useState<ParceiroResumo[]>([])
  const [totParceiros, setTotParceiros] = useState(0)
  const [qtdParceiros, setQtdParceiros] = useState(0)
  const [truncado, setTruncado] = useState(false)
  const [carregandoPar, setCarregandoPar] = useState(false)
  const [erroPar, setErroPar] = useState('')

  const qCampo = campo === 'data' ? '&campo=data' : ''
  const qEmp = emp ? '&empresa=' + emp : ''

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    pegar(`/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=${ano}&mes=${mes}${qEmp}${qCampo}`)
      .then((d: any) => {
        if (!vivo) return
        if (!d || d.ok === false) throw new Error(d?.erro || 'resposta invalida')
        setMeses((d.meses || []) as MesResumo[])
        setRodape(d.rodape || null)
        setNota(String(d.nota || ''))
      })
      .catch((e: any) => vivo && setErro(String(e?.message || e)))
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
  }, [ano, mes, emp, campo])

  /** clique na celula: tipo x mes x valor */
  const abrirParceiros = (tipo: TipoResumo, mes: string) => {
    setDrill({ tipo, mes })
    setParceiros([])
    setTotParceiros(0)
    setErroPar('')
    setCarregandoPar(true)
    pegar(
      `/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=${ano}&mes=${mes}` +
        `&parceiro=${tipo}&mesalvo=${mes}${qEmp}${qCampo}`,
    )
      .then((d: any) => {
        if (!d || d.ok === false) throw new Error(d?.erro || 'resposta invalida')
        setParceiros((d.parceiros || []) as ParceiroResumo[])
        setTotParceiros(Number(d.total) || 0)
        setQtdParceiros(Number(d.qtd_parceiros) || 0)
        setTruncado(d.truncado === true)
      })
      .catch((e: any) => setErroPar(String(e?.message || e)))
      .finally(() => setCarregandoPar(false))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 md:p-8">
      <div className="flex max-h-full w-full max-w-[1180px] flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        {/* cabecalho */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-4 py-3">
          <div>
            <h3 className="text-base font-semibold text-gray-900">
              Resumo do Fluxo de Caixa — {ano}
            </h3>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Nível 1 · mês × tipo ·{' '}
              {campo === 'data' ? 'data de negociação' : 'data de vencimento'}
              {emp ? ' · loja ' + emp : ' · todas as lojas'}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="rounded-md border border-gray-300 px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-50"
          >
            Fechar
          </button>
        </div>

        {/* corpo */}
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          {carregando && <div className="py-10 text-center text-sm text-gray-500">Carregando…</div>}
          {erro && !carregando && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {erro}
            </div>
          )}
          {!carregando && !erro && meses.length === 0 && (
            <div className="py-10 text-center text-sm text-gray-500">
              Nenhum lançamento no período.
            </div>
          )}
          {!carregando && !erro && meses.length > 0 && (
            <>
              <table className="w-full border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 bg-gray-100">
                  <tr>
                    <th className="px-2 py-1.5 text-left font-semibold text-gray-700">Mês</th>
                    {COLUNAS_TIPO.map((t) => (
                      <th key={t} className="px-2 py-1.5 text-right font-semibold text-gray-700">
                        {TIPOS.find((x) => x.id === t)?.rotulo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {meses.map((d) => (
                    <tr key={d.mes} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td className="px-2 py-1 font-semibold tabular-nums text-gray-800">
                        {d.rotulo}
                      </td>
                      {COLUNAS_TIPO.map((t) => (
                        <td key={t} className="px-2 py-1 text-right">
                          <button
                            type="button"
                            onClick={() => abrirParceiros(t, d.mes)}
                            title={`Ver parceiros de ${TIPOS.find((x) => x.id === t)?.rotulo} em ${d.rotulo}`}
                            className="w-full cursor-pointer rounded px-1 py-0.5 text-right tabular-nums text-teal-800 underline decoration-dotted decoration-teal-400 underline-offset-2 hover:bg-teal-50"
                          >
                            {brl(Number((d as any)[t]) || 0)}
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 bg-gray-50">
                  <tr style={{ borderTop: '2px solid #d1d5db' }}>
                    <td className="px-2 py-1.5 font-bold text-gray-900">TOTAL</td>
                    {COLUNAS_TIPO.map((t) => (
                      <td
                        key={t}
                        className="px-2 py-1.5 text-right font-bold tabular-nums text-gray-900"
                      >
                        {brl(Number(rodape?.[t]) || 0)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
              {nota && <p className="mt-2 text-[10px] leading-snug text-gray-400">{nota}</p>}
            </>
          )}
        </div>

        {/* N2 — parceiros */}
        {drill && (
          <div className="flex min-h-0 flex-1 flex-col border-t-2 border-teal-500 bg-teal-50/30">
            <div className="flex items-center justify-between gap-3 border-b border-teal-200 px-4 py-2">
              <div className="text-[12px] text-teal-900">
                <span className="font-semibold">
                  {TIPOS.find((t) => t.id === drill.tipo)?.rotulo}
                </span>{' '}
                em <span className="font-semibold">{drill.mes}</span> · parceiros do maior para o
                menor
                {!carregandoPar && parceiros.length > 0 && (
                  <span className="ml-2 text-gray-600">
                    ({qtdParceiros || parceiros.length} parceiros · {brl(totParceiros)})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrill(null)}
                className="rounded-md border border-teal-300 bg-white px-2 py-0.5 text-[11px] text-teal-800 hover:bg-teal-50"
              >
                Voltar
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-4 py-2">
              {carregandoPar && (
                <div className="py-6 text-center text-sm text-gray-500">Carregando parceiros…</div>
              )}
              {erroPar && !carregandoPar && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {erroPar}
                </div>
              )}
              {!carregandoPar && !erroPar && parceiros.length === 0 && (
                <div className="py-6 text-center text-sm text-gray-500">
                  Nenhum parceiro neste tipo no mês.
                </div>
              )}
              {!carregandoPar && !erroPar && truncado && (
                <p className="mb-1 text-[10px] text-amber-700">
                  O ERP devolve no máximo {parceiros.length} linhas por consulta. O total acima é
                  exato; a lista mostra os {parceiros.length} maiores valores.
                </p>
              )}
              {!carregandoPar && !erroPar && parceiros.length > 0 && (
                <table className="w-full border-collapse text-[12px]">
                  <thead className="sticky top-0 bg-teal-100/90">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-semibold text-teal-900">Mês</th>
                      <th className="px-2 py-1.5 text-left font-semibold text-teal-900">
                        Parceiro
                      </th>
                      <th className="px-2 py-1.5 text-right font-semibold text-teal-900">
                        Valor agrupado
                      </th>
                      <th className="px-2 py-1.5 text-right font-semibold text-teal-900">
                        Títulos
                      </th>
                      <th className="px-2 py-1.5 text-right font-semibold text-teal-900">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parceiros.map((p, i) => {
                      const pct = totParceiros ? (p.valor / totParceiros) * 100 : 0
                      return (
                        <tr
                          key={(p.codparc ?? 'x') + '-' + i}
                          style={{ borderBottom: '1px solid #d1fae5' }}
                        >
                          <td className="px-2 py-1 tabular-nums text-gray-600">{drill.mes}</td>
                          <td className="px-2 py-1 text-gray-800">
                            <span className="mr-1.5 text-[10px] tabular-nums text-gray-400">
                              {p.codparc ?? '—'}
                            </span>
                            {p.parceiro || '(sem parceiro)'}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums font-medium text-gray-900">
                            {brl(p.valor)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-gray-500">
                            {p.qtd}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-gray-500">
                            {pct.toFixed(1)}%
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
