import { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'

/**
 * TELA RESUMO DO FLUXO DE CAIXA — TAREFA CASHFLOW e, 21/12/2026.
 * ============================================================
 * REGUA: a mesma do card, e mora na rota (`?fluxo=resumo`). A tela desenha.
 *
 * MUDANCA DE 21/12 (segunda rodada):
 *  - e) NAO e' mais tela sobreposta. E' um PAINEL NO MESMO NIVEL: ocupa a area
 *       da grade, dentro do proprio card, com o N1 e o N2 trocando no lugar
 *       ("ao clicar na celula ... deve-se abrir tela N2 no mesmo nivel, ao
 *        inves de abrir tela sobreposta").
 *  - a) Botao "Colunas" no N1 e no N2 (editar/exibir/ocultar/mover).
 *  - e1) No N2, a direita de "%": R$ M.A, Média ano, % Var M.A e % Var Ano.
 *
 * ATENCAO MEDIDA: CAPEX esta DENTRO de DESPESAS nesta regua (medido em
 * dez/2026: CAPEX 407.687,59 e subconjunto dos 7.566.754,39 de despesa).
 * Por isso "Todos" = CMV + Despesas; somar Capex de novo contaria o mesmo
 * titulo duas vezes. A tela diz isso em nota.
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
  /** medias calculadas no servidor (e1) */
  ma?: number | null
  media_ano?: number | null
}

const TIPOS: { id: TipoResumo; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'cmv', rotulo: 'CMV' },
  { id: 'despesas', rotulo: 'Despesas' },
  { id: 'receitas', rotulo: 'Receitas' },
  { id: 'capex', rotulo: 'Capex' },
]

const COLUNAS_TIPO: TipoResumo[] = ['todos', 'cmv', 'despesas', 'receitas', 'capex']

const brl = (v: number | null | undefined) =>
  v === null || v === undefined
    ? '—'
    : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)

const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : (v >= 0 ? '' : '') + v.toFixed(1).replace('.', ',') + '%'

const corVar = (v: number | null | undefined) =>
  v === null || v === undefined
    ? 'text-gray-400'
    : v > 0
      ? 'text-emerald-700'
      : v < 0
        ? 'text-red-700'
        : 'text-gray-500'

function token(): string {
  return ((pb as any)?.authStore?.token as string) || ''
}

async function pegar(url: string): Promise<any> {
  const base = (pb as any).baseURL || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 290000)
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
  range,
  onFechar,
}: {
  ano: number
  mes: number
  emp: number | null
  campo: 'venc' | 'data' | 'baixa'
  /** periodo marcado no card; quando existe, o Resumo recorta por ele */
  range?: { de: string; ate: string } | null
  onFechar: () => void
}) {
  const [meses, setMeses] = useState<MesResumo[]>([])
  const [rodape, setRodape] = useState<any>(null)
  const [nota, setNota] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  /** N2 — no MESMO nivel: quando preenchido, o painel mostra o N2 no lugar */
  const [drill, setDrill] = useState<{ tipo: TipoResumo; mes: string; rotulo: string } | null>(null)
  const [parceiros, setParceiros] = useState<ParceiroResumo[]>([])
  const [totParceiros, setTotParceiros] = useState(0)
  const [qtdParceiros, setQtdParceiros] = useState(0)
  const [truncado, setTruncado] = useState(false)
  const [carregandoPar, setCarregandoPar] = useState(false)
  const [erroPar, setErroPar] = useState('')

  /** a) menu de colunas, um por nivel */
  const [menuN1, setMenuN1] = useState(false)
  const [menuN2, setMenuN2] = useState(false)

  const qCampo = campo === 'data' ? '&campo=data' : campo === 'baixa' ? '&campo=baixa' : ''
  /**
   * PERIODO DO CARD VALE NO RESUMO — 21/12/2026.
   * Antes o Resumo ignorava o periodo e mostrava sempre os 12 meses do ano,
   * com rodape do ano inteiro. MEDIDO: com 01/11-30/11 na tela, o Resumo
   * devolvia janeiro a dezembro.
   */
  const qPeriodo = range && range.de && range.ate ? '&de=' + range.de + '&ate=' + range.ate : ''
  const qEmp = emp ? '&empresa=' + emp : ''
  const rotuloCampo =
    campo === 'data'
      ? 'data de negociação'
      : campo === 'baixa'
        ? 'data de baixa'
        : 'data de vencimento'

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    pegar(
      `/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=${ano}&mes=${mes}${qEmp}${qCampo}${qPeriodo}`,
    )
      .then((d: any) => {
        if (!vivo) return
        if (!d || d.ok === false) throw new Error(d?.erro || 'resposta inválida')
        setMeses((d.meses || []) as MesResumo[])
        setRodape(d.rodape || null)
        setNota(String(d.nota || ''))
      })
      .catch((e: any) => vivo && setErro(String(e?.message || e)))
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
  }, [ano, mes, emp, campo, qPeriodo])

  const abrirParceiros = (tipo: TipoResumo, m: MesResumo) => {
    setDrill({ tipo, mes: m.mes, rotulo: m.rotulo })
    setParceiros([])
    setTotParceiros(0)
    setQtdParceiros(0)
    setTruncado(false)
    setErroPar('')
    setCarregandoPar(true)
    pegar(
      `/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=${ano}&mes=${mes}` +
        `&parceiro=${tipo}&mesalvo=${m.mes}${qEmp}${qCampo}${qPeriodo}`,
    )
      .then((d: any) => {
        if (!d || d.ok === false) throw new Error(d?.erro || 'resposta inválida')
        const lista = (d.parceiros || []) as ParceiroResumo[]
        setParceiros(lista)
        setTotParceiros(Number(d.total) || 0)
        setQtdParceiros(Number(d.qtd_parceiros) || lista.length)
        setTruncado(d.truncado === true)
      })
      .catch((e: any) => setErroPar(String(e?.message || e)))
      .finally(() => setCarregandoPar(false))
  }

  /* ---------------- N1: mes x tipo ---------------- */
  const colunasN1 = useMemo<ColunaGrid<MesResumo>[]>(
    () => [
      {
        key: 'mes',
        titulo: 'Mês',
        largura: 110,
        min: 80,
        fixa: true,
        render: (d) => <span className="font-semibold tabular-nums">{d.rotulo}</span>,
        valorOrdenacao: (d) => d.mes,
      },
      ...COLUNAS_TIPO.map((t) => ({
        key: t,
        titulo: TIPOS.find((x) => x.id === t)?.rotulo || t,
        largura: 145,
        min: 100,
        alinhamento: 'right' as const,
        render: (d: MesResumo) => (
          <button
            type="button"
            onClick={() => abrirParceiros(t, d)}
            title={`Ver parceiros de ${TIPOS.find((x) => x.id === t)?.rotulo} em ${d.rotulo}`}
            className="w-full cursor-pointer rounded px-1 py-0.5 text-right tabular-nums text-teal-800 underline decoration-dotted decoration-teal-400 underline-offset-2 hover:bg-teal-50"
          >
            {brl(Number((d as any)[t]) || 0)}
          </button>
        ),
        valorOrdenacao: (d: MesResumo) => Number((d as any)[t]) || 0,
      })),
    ],
    [ano, mes, emp, campo, qPeriodo],
  )

  const rodapeN1 = useMemo(() => {
    const out: any = {}
    if (!rodape) return out
    for (const t of COLUNAS_TIPO) out[t] = brl(Number(rodape[t]) || 0)
    return out
  }, [rodape])

  /* ---------------- N2: parceiros ---------------- */
  const colunasN2 = useMemo<ColunaGrid<ParceiroResumo>[]>(
    () => [
      {
        key: 'mes',
        titulo: 'Mês',
        largura: 92,
        min: 70,
        render: () => <span className="tabular-nums text-gray-600">{drill?.mes || ''}</span>,
      },
      {
        key: 'parceiro',
        titulo: 'Parceiro',
        largura: 330,
        min: 160,
        fixa: true,
        render: (p) => (
          <span className="text-gray-800">
            <span className="mr-1.5 text-[10px] tabular-nums text-gray-400">
              {p.codparc ?? '—'}
            </span>
            {p.parceiro || '(sem parceiro)'}
          </span>
        ),
      },
      {
        key: 'valor',
        titulo: 'Valor agrupado',
        largura: 140,
        min: 100,
        alinhamento: 'right',
        render: (p) => (
          <span className="tabular-nums font-medium text-gray-900">{brl(p.valor)}</span>
        ),
        valorOrdenacao: (p) => p.valor,
      },
      {
        key: 'qtd',
        titulo: 'Títulos',
        largura: 82,
        min: 60,
        alinhamento: 'right',
        render: (p) => <span className="tabular-nums text-gray-500">{p.qtd}</span>,
        valorOrdenacao: (p) => p.qtd,
      },
      {
        key: 'pct',
        titulo: '%',
        largura: 78,
        min: 55,
        alinhamento: 'right',
        render: (p) => (
          <span className="tabular-nums text-gray-500">
            {totParceiros
              ? ((p.valor / totParceiros) * 100).toFixed(1).replace('.', ',') + '%'
              : '—'}
          </span>
        ),
        valorOrdenacao: (p) => (totParceiros ? p.valor / totParceiros : 0),
      },
      /* ---- e1) as 4 colunas novas, a direita de "%" ---- */
      {
        key: 'ma',
        titulo: 'R$ M.A',
        largura: 130,
        min: 95,
        alinhamento: 'right',
        tooltip: 'Média mensal do parceiro neste tipo nos meses fechados do ano',
        render: (p) => <span className="tabular-nums text-gray-700">{brl(p.ma ?? null)}</span>,
        valorOrdenacao: (p) => Number(p.ma) || 0,
      },
      {
        key: 'media_ano',
        titulo: 'Média ano',
        largura: 130,
        min: 95,
        alinhamento: 'right',
        tooltip: 'Total do parceiro no ano dividido pelos meses com movimento',
        render: (p) => (
          <span className="tabular-nums text-gray-700">{brl(p.media_ano ?? null)}</span>
        ),
        valorOrdenacao: (p) => Number(p.media_ano) || 0,
      },
      {
        key: 'var_ma',
        titulo: '% Var M.A',
        largura: 100,
        min: 75,
        alinhamento: 'right',
        tooltip: 'Valor agrupado contra a média mensal do parceiro',
        render: (p) => {
          const v = p.ma ? ((p.valor - Number(p.ma)) / Number(p.ma)) * 100 : null
          return <span className={'tabular-nums ' + corVar(v)}>{pct(v)}</span>
        },
        valorOrdenacao: (p) => (p.ma ? p.valor - Number(p.ma) : 0),
      },
      {
        key: 'var_ano',
        titulo: '% Var Ano',
        largura: 100,
        min: 75,
        alinhamento: 'right',
        tooltip: 'Valor agrupado contra a média do ano do parceiro',
        render: (p) => {
          const v = p.media_ano
            ? ((p.valor - Number(p.media_ano)) / Number(p.media_ano)) * 100
            : null
          return <span className={'tabular-nums ' + corVar(v)}>{pct(v)}</span>
        },
        valorOrdenacao: (p) => (p.media_ano ? p.valor - Number(p.media_ano) : 0),
      },
    ],
    [drill, totParceiros],
  )

  return (
    /**
     * PAINEL NO MESMO NIVEL — item e.
     * Nada de `fixed inset-0` nem fundo escuro: este bloco e' IRMAO da grade
     * dentro do card e ocupa o lugar dela. Fecha voltando para o Fluxo.
     */
    <div className="rounded-md border border-gray-200 bg-white">
      {/* barra do topo: nivel, legenda e botoes */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-2 py-1.5">
        <span className="text-[11px] font-semibold text-gray-800">
          {drill ? 'Nível 2 · parceiros' : 'Nível 1 · mês × tipo'}
        </span>
        <span className="text-[10px] text-gray-500">
          {drill ? `${TIPOS.find((t) => t.id === drill.tipo)?.rotulo} em ${drill.rotulo} · ` : ''}
          {rotuloCampo} · {emp ? 'loja ' + emp : 'todas as lojas'}
        </span>

        <div className="ml-auto flex items-center gap-1.5">
          {/* a) COLUNAS NO N1 */}
          {!drill && (
            <button
              type="button"
              onClick={() => setMenuN1((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-0.5 text-[11px] text-gray-700 hover:bg-gray-50"
              title="Editar, exibir, ocultar e mover as colunas deste nível"
            >
              <span aria-hidden>▦</span> Colunas
            </button>
          )}
          {/* a) COLUNAS NO N2 */}
          {drill && (
            <>
              <button
                type="button"
                onClick={() => setDrill(null)}
                className="rounded-md border border-teal-300 bg-white px-2 py-0.5 text-[11px] text-teal-800 hover:bg-teal-50"
              >
                ← Voltar ao N1
              </button>
              <button
                type="button"
                onClick={() => setMenuN2((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-0.5 text-[11px] text-gray-700 hover:bg-gray-50"
                title="Editar, exibir, ocultar e mover as colunas deste nível"
              >
                <span aria-hidden>▦</span> Colunas
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onFechar}
            className="rounded-md border border-gray-300 px-2 py-0.5 text-[11px] text-gray-600 hover:bg-gray-50"
          >
            Fechar
          </button>
        </div>
      </div>

      {/* corpo — N1 e N2 no MESMO lugar */}
      <div className="px-2 py-2">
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
        {!carregando && !erro && meses.length > 0 && !drill && (
          <>
            <GridConfiguravel
              id="casafruti-fluxo-resumo"
              colunas={colunasN1 as any}
              linhas={meses}
              chaveLinha={(d: MesResumo) => d.mes}
              /**
               * A PROPS CERTA E' `rodapePorColuna` — 21/12/2026.
               * `rodape` espera um ReactNode; eu passei um objeto de totais e
               * o React estourou ("Objects are not valid as a React child"),
               * derrubando a tela inteira ao abrir o Resumo. `rodapePorColuna`
               * existe justamente para o mapa {chaveDaColuna: total} e monta a
               * linha na ordem das colunas visiveis.
               */
              rodapePorColuna={rodapeN1}
              menuColunas={menuN1}
              onFecharColunas={() => setMenuN1(false)}
            />
            {nota && <p className="mt-1.5 text-[10px] leading-snug text-gray-400">{nota}</p>}
          </>
        )}

        {drill && (
          <>
            {carregandoPar && (
              <div className="py-8 text-center text-sm text-gray-500">Carregando parceiros…</div>
            )}
            {erroPar && !carregandoPar && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {erroPar}
              </div>
            )}
            {!carregandoPar && !erroPar && parceiros.length === 0 && (
              <div className="py-8 text-center text-sm text-gray-500">
                Nenhum parceiro neste tipo no mês.
              </div>
            )}
            {!carregandoPar && !erroPar && parceiros.length > 0 && (
              <>
                <div className="mb-1 flex flex-wrap items-baseline gap-x-3 text-[10px] text-gray-500">
                  <span>
                    {qtdParceiros} parceiros · total{' '}
                    <span className="font-semibold text-gray-800">{brl(totParceiros)}</span>
                  </span>
                  <span>do maior para o menor</span>
                  {truncado && (
                    <span className="text-amber-700">
                      o ERP devolve no máximo {parceiros.length} linhas por consulta; o total é
                      exato
                    </span>
                  )}
                </div>
                <GridConfiguravel
                  id="casafruti-fluxo-resumo-n2"
                  colunas={colunasN2 as any}
                  linhas={parceiros}
                  chaveLinha={(p: ParceiroResumo, i: number) => String(p.codparc ?? 'x') + '-' + i}
                  menuColunas={menuN2}
                  onFecharColunas={() => setMenuN2(false)}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
