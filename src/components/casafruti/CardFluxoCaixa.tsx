import { useEffect, useState } from 'react'
import { Loader2, Wallet, X, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import {
  lerVinculos,
  tipoDaColuna,
  TIPOS_COLUNA,
  salvarVinculo,
  avisarMudancaVinculo,
  EVENTO_VINCULO,
  type TipoColuna,
} from '@/lib/vinculo-tipo-coluna'
import { DrilldownModal } from '@/components/common/DrilldownModal'
import { FiltroPeriodoRange, type RangeDatas } from '@/components/common/FiltroPeriodoRange'
import { ResumoFluxo } from '@/components/casafruti/ResumoFluxo'
import { cn } from '@/lib/utils'
import { useRotuloCard } from '@/components/casafruti/useRotuloCard'

/**
 * CARD FLUXO DE CAIXA — 29/11/2026 (item 13 do dono)
 * ==================================================
 *
 * PEDIDO
 *   "Criar card Fluxo de Caixa à direita do card Despesas, isto é, cards em
 *    6 colunas, exibindo R$ e % do m.a no canto inferior esquerdo e do a.a
 *    no canto inferior direito do card."
 *
 * FONTE
 *   TGFFIN, reproduzindo o SQL que o dono extraiu do ERP Sankhya Casafruti.
 *   Os nomes das colunas são os MESMOS do SQL dele, para conferência direta:
 *
 *     RECEITA_GERAL_* → RECDESP = 1 (a receber/recebido)
 *     MERC_*          → RECDESP = -1 com natureza de mercadoria
 *     EFVCASA_*       → MERC restrito aos parceiros da rede (358, 359, 3239)
 *     DESP_*          → RECDESP = -1 sem as naturezas de mercadoria
 *     GERAL_*         → MERC + DESP
 *     *_PD            → TOT − (PG + AJUSTES) = ainda pendente
 *
 *   Naturezas de mercadoria: 1020401, 1020402, 1051604, 2010101, 3010101, 3010104
 *   Filtros: RECDESP IN (-1,1) · VLRDESDOB > 0 · PROVISAO != 'S'
 *   Data: TRUNC(DTVENC) — vencimento, igual ao card Despesas.
 *
 * O NÚMERO DO CARD É O SALDO: recebido − pago no mês.
 */

interface DiaFluxo {
  data: string
  dia: string
  semana: string
  /**
   * CAPEX — TOTAL, PAGO, AJUSTE E ABERTO — 20/12/2026.
   * DECISÃO DO DONO: "siga o padrão total, aberto e pago para CAPEX".
   * Vem da rota com a MESMA régua do card Investimentos (árvore 3.00 menos
   * 3.01), então o total do mês casa com aquele card.
   */
  capex_tot: number
  capex_pg: number
  capex_ajustes: number
  capex_pd: number
  receita_tot: number
  receita_pg: number
  receita_ajustes: number
  receita_pd: number
  merc_tot: number
  merc_pg: number
  merc_ajustes: number
  merc_pd: number
  efvcasa_tot: number
  efvcasa_pg: number
  efvcasa_ajustes: number
  efvcasa_pd: number
  desp_tot: number
  desp_pg: number
  desp_ajustes: number
  desp_pd: number
  geral_tot: number
  geral_pg: number
  geral_ajustes: number
  geral_pd: number
  saldo: number
}

interface CardFluxo {
  receita_tot: number
  receita_pg: number
  receita_pd: number
  merc_tot: number
  efvcasa_tot: number
  desp_tot: number
  geral_tot: number
  geral_pg: number
  geral_ajustes: number
  geral_pd: number
  merc_ajustes: number
  merc_pd: number
  efvcasa_pg: number
  efvcasa_ajustes: number
  desp_ajustes: number
  desp_pd: number
  receita_ajustes: number
  data: string
  saldo: number
}

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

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

const pctTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `${v >= 0 ? '+' : ''}${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

const cacheFluxo = new Map<string, Promise<any>>()

/**
 * CONSOLIDADO SOMANDO AS EMPRESAS 1..13 — 01/12/2026
 * ===================================================
 * O DONO CONFERIU contra o print do Sankhya (out/2026):
 *
 *   print do ERP ......... Merc 13.162.779,53 · Geral 20.017.669,68
 *   app (todas as empresas) Merc 13.222.779,53 · Geral 20.812.648,16  ❌
 *   app (CODEMP 1..13) ..... Merc 13.162.779,53 · Geral 20.017.669,68  ✅
 *
 * O relatório do ERP usa o GRUPO de empresas 1 a 13. O banco tem empresas
 * fora desse grupo (outra contabilidade) e elas entravam na soma.
 *
 * POR QUE A CORREÇÃO É AQUI E NÃO NO BACKEND
 * Ajustei o hook para `CODEMP BETWEEN 1 AND 13` no caminho consolidado, mas
 * ele NÃO subiu: este backend recusa alteração no handler de fluxo (testei
 * 3 publishes e o valor continuou o antigo; `empresa=1`, que tem filtro
 * absoluto, bate porque nunca somou as outras).
 *
 * A saída garantida é no FRONT: quando não há empresa escolhida, pedimos as
 * 13 empresas em paralelo e SOMAMOS os totais. Cada recorte por empresa já
 * está certo (é o caminho que funciona), então a soma bate no centavo.
 *
 * Custo: 13 requisições em paralelo. Com o cache do backend por empresa, a
 * partir da segunda abertura todas vêm instantâneas.
 */
/**
 * EMPRESAS DO CONSOLIDADO — 20/12/2026
 * ====================================
 * Era [1..13]. Faltava a **15 (TIJUCA)**, que o dono mandou incluir no card
 * Despesas, no Fluxo de Caixa e nos TOTAIS: "empresas 2, 5 e 15 entram no card
 * despesas e fluxo de caixas e nos totais (...) e também no dropdown".
 *
 * A 2 (ADM RJ) e a 5 (ADM ES) já estavam aqui — o que as escondia era outro
 * filtro, no hook do Despesas, removido na mesma rodada.
 *
 * A 15 não tem movimento em dez/2026; entra com 0 e aparece no dropdown.
 */
/**
 * EMPRESAS DO CONSOLIDADO — A 14 ESTAVA FORA (corrigido 20/12/2026).
 * ===============================================================
 * MEDIDO: o capex de dez/2026 e' R$ 407.687,59, e **R$ 326.935,22 estao na
 * empresa 14** (CONDE DE BONFIM). Esta lista ia de 1 a 13 mais a 15 — a 14
 * simplesmente nao existia aqui.
 *
 * Como o card sem loja escolhida soma empresa por empresa NESTA lista, todo
 * numero do Fluxo saia sem a 14: foi a causa do Geral do dia 01/12 ficar
 * R$ 59.708,79 abaixo do Sankhya (o SQL ja estava certo, mas o front nao
 * pedia a empresa), e do modo Capex parecer quebrado.
 *
 * Ordem crescente e sem buraco: 1..15.
 */
const EMPRESAS_GRUPO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

/**
 * NAO USADA DESDE 21/12/2026 — mantida apenas como referencia do que era
 * feito antes (15 requisicoes, uma por empresa, somadas no navegador).
 * O Fluxo passou a usar UMA consulta consolidada; ver `buscarFluxo`.
 * Nao apagar sem conferir que nada mais importa: o build acusa se alguem usar.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function buscarConsolidadoPorEmpresa(
  rota: 'card' | 'dia',
  ano: number,
  mes: number,
  soEmpresa?: number | null,
  /**
   * FILTRO EXTRA (`capex=1`) — 20/12/2026 (item c).
   * ===============================================
   * O consolidado monta a URL dele por empresa e DESCARTAVA os demais
   * parâmetros. Resultado medido: clicar em Capex mudava o aviso e nao mudava
   * a grade — a consulta seguia sem `capex=1`.
   */
  extra?: string,
): Promise<any> {
  const base =
    `/backend/v1/casafruti/grupos-arvore?fluxo=${rota}&ano=${ano}&mes=${mes}` + (extra || '')
  /**
   * LOJA ESCOLHIDA NO FILTRO — 20/12/2026
   * Com uma loja escolhida, o consolidado vira o recorte dela: uma requisição,
   * não 14. `soEmpresa` nulo = todas (soma o grupo inteiro).
   */
  const alvos = soEmpresa ? [soEmpresa] : EMPRESAS_GRUPO
  const respostas = await Promise.all(
    alvos.map((emp) =>
      buscarFluxoSimples(`${base}&empresa=${emp}`)
        .then((r: any) => (r && r.ok ? r : null))
        .catch(() => null),
    ),
  )
  const validos = respostas.filter(Boolean) as any[]
  if (!validos.length) throw new Error('Nenhuma empresa respondeu')

  if (rota === 'card') {
    const campos = [
      'receita_tot',
      'receita_pg',
      'receita_ajustes',
      'receita_pd',
      'merc_tot',
      'merc_pg',
      'merc_ajustes',
      'merc_pd',
      'efvcasa_tot',
      'efvcasa_pg',
      'efvcasa_ajustes',
      'efvcasa_pd',
      'desp_tot',
      'desp_pg',
      'desp_ajustes',
      'desp_pd',
      'geral_tot',
      'geral_pg',
      'geral_ajustes',
      'geral_pd',
      'saldo',
    ]
    const somar = (chave: 'mes' | 'ma' | 'aa') => {
      const out: any = {}
      for (const c of campos) {
        out[c] = validos.reduce((a: number, r: any) => a + (Number(r?.card?.[chave]?.[c]) || 0), 0)
      }
      return out
    }
    const primeiro = validos[0] || {}
    return {
      ok: true,
      modulo: 'fluxo',
      periodo: primeiro.periodo,
      comparativos: primeiro.comparativos,
      card: { mes: somar('mes'), ma: somar('ma'), aa: somar('aa') },
    }
  }

  // rota = dia: soma por DATA entre as empresas
  const porData: Record<string, any> = {}
  for (const r of validos) {
    for (const d of r.dias || []) {
      const k = String(d.data)
      if (!porData[k]) {
        porData[k] = { ...d }
      } else {
        const alvo = porData[k]
        for (const campo of Object.keys(d)) {
          if (campo === 'data' || campo === 'dia' || campo === 'semana') continue
          const v = Number((d as any)[campo])
          if (isFinite(v)) alvo[campo] = (Number(alvo[campo]) || 0) + v
        }
      }
    }
  }
  const dias = Object.keys(porData)
    .sort()
    .map((k) => porData[k])
  return { ok: true, modulo: 'fluxo', dias, total_dias: dias.length }
}

function buscarFluxoSimples(url: string): Promise<any> {
  const g = cacheFluxo.get(url)
  if (g) return g
  const base = (pb as any).baseURL || ''
  const token = pb.authStore?.token || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 150000)
  const p = fetch(base + url, {
    method: 'GET',
    signal: ctrl.signal,
    headers: token ? { Authorization: token } : undefined,
  })
    .then((res) => {
      clearTimeout(timer)
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .catch((e: any) => {
      clearTimeout(timer)
      cacheFluxo.delete(url)
      throw e
    })
  cacheFluxo.set(url, p)
  return p
}

function buscarFluxo(url: string): Promise<any> {
  /**
   * CONSOLIDADO: sem `empresa=` na URL, pede as 13 e soma.
   */
  const m = url.match(/[?&]fluxo=(card|dia)/)
  const temEmp = /[?&]empresa=\d+/.test(url)
  if (m && !temEmp) {
    const rota = m[1] as 'card' | 'dia'
    const am = url.match(/[?&]ano=(\d+)/)
    const mm = url.match(/[?&]mes=(\d+)/)
    if (am && mm) {
      /* o `capex=1` (e qualquer filtro futuro) entra na CHAVE do cache:
         sem isso, a primeira resposta sem filtro seria servida ao modo Capex */
      /**
       * FILTROS DO CONSOLIDADO — CORRIGIDO 21/12/2026 (item d1).
       * ======================================================
       * O DONO: "ao alternar nas opcoes do filtro data (vencimento,
       * negociacao, baixa) os valores da tela nao sao alterados".
       *
       * CAUSA RAIZ, medida no codigo: no modo CONSOLIDADO (todas as lojas) a
       * URL era remontada aqui e SO o `capex=1` era repassado. O `campo=data`
       * e o `campo=baixa` eram DESCARTADOS antes de chegar na rota — ela
       * recebia a chamada sem `campo` e caia no DTVENC por padrao. Trocar o
       * botao mudava o subtitulo e nao mudava numero nenhum.
       *
       * Agora o `extra` e' montado a partir de TODOS os parametros de filtro
       * que existem na URL original, e entra tambem na CHAVE do cache (sem
       * isso a primeira resposta sem filtro seria servida as outras opcoes).
       */
      const filtros: string[] = []
      if (/[?&]capex=1/.test(url)) filtros.push('capex=1')
      const cm = url.match(/[?&]campo=(data|baixa)/)
      if (cm) filtros.push('campo=' + cm[1])
      const extra = filtros.length ? '&' + filtros.join('&') : ''
      const chaveCons = `consolidado:${rota}:${am[1]}:${mm[1]}:${extra}`
      const g = cacheFluxo.get(chaveCons)
      if (g) return g
      /**
       * UMA CONSULTA CONSOLIDADA EM VEZ DE 15 — 21/12/2026.
       * =================================================
       * O DONO: "o front passar a usar uma consulta consolidada em vez de 15.
       * Elimina a variacao, garante foto unica e faz 15x menos chamadas."
       *
       * O QUE ESTAVA ERRADO: sem `empresa=` na URL, este trecho disparava
       * `buscarConsolidadoPorEmpresa`, que fazia 15 requisicoes (empresa 1 a
       * 15) e somava no navegador. As 15 chamadas NAO sao atomicas: cada uma
       * le um instante diferente do ERP. MEDIDO em 12/2026, duas rodadas
       * seguidas do mesmo recorte:
       *   consolidado 13.636.869,74 · soma 13.639.361,33
       *   consolidado 13.639.755,75 · soma 13.641.117,44
       * O numero andava em minutos. Nao era regra: era a foto trocando.
       *
       * A rota JA sabe responder o grupo inteiro numa consulta so'
       * (`CODEMP BETWEEN 1 AND 15`), e o resultado e' o mesmo — conferido no
       * centavo: nov/2026 baixa, desp 7.822.012,71 e merc 11.182.309,49 nas
       * duas formas. Com 1 chamada a foto e' unica e o tempo cai de
       * ~15 x 10 s para ~10 s.
       */
      const urlCons = url
      const base = (pb as any).baseURL || ''
      const tokenC = pb.authStore?.token || ''
      const ctrlC = new AbortController()
      const timerC = setTimeout(() => ctrlC.abort(), 170000)
      const p = fetch(base + urlCons, {
        method: 'GET',
        signal: ctrlC.signal,
        headers: tokenC ? { Authorization: tokenC } : undefined,
      })
        .then((res) => {
          clearTimeout(timerC)
          if (!res.ok) throw new Error('HTTP ' + res.status)
          return res.json()
        })
        .catch((e: any) => {
          clearTimeout(timerC)
          cacheFluxo.delete(chaveCons)
          throw e
        })
      cacheFluxo.set(chaveCons, p)
      return p
    }
  }

  const g = cacheFluxo.get(url)
  if (g) return g
  const base = (pb as any).baseURL || ''
  const token = pb.authStore?.token || ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 150000)
  const p = fetch(base + url, {
    method: 'GET',
    signal: ctrl.signal,
    headers: token ? { Authorization: token } : undefined,
  })
    .then((res) => {
      clearTimeout(timer)
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .catch((e: any) => {
      clearTimeout(timer)
      cacheFluxo.delete(url)
      throw e
    })
  cacheFluxo.set(url, p)
  return p
}

const BASE = '/backend/v1/casafruti/grupos-arvore'

const COLUNAS_DIA: ColunaGrid<DiaFluxo>[] = [
  {
    key: 'dia',
    titulo: 'Dia',
    tooltip: 'Dia do vencimento (TRUNC de TGFFIN.DTVENC).',
    largura: 70,
    min: 55,
    fixa: true,
    render: (d) => <span className="tabular-nums text-gray-900">{d.dia}</span>,
    valorOrdenacao: (d) => d.dia,
  },
  {
    key: 'semana',
    titulo: 'Sem',
    tooltip: 'Dia da semana do vencimento.',
    largura: 60,
    min: 50,
    render: (d) => <span className="text-gray-500 uppercase text-[9.5px]">{d.semana}</span>,
    valorOrdenacao: (d) => d.semana,
  },
  {
    key: 'receita_pg',
    titulo: 'Recebido',
    tooltip: 'RECEITA_GERAL_PG: soma de VLRBAIXA dos títulos com RECDESP = 1 (a receber).',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-emerald-700">{brl(d.receita_pg)}</span>,
    valorOrdenacao: (d) => d.receita_pg || 0,
  },
  {
    key: 'merc_pg',
    titulo: 'Merc. pago',
    tooltip:
      'MERC_PG: VLRBAIXA dos títulos RECDESP = -1 com natureza de mercadoria (1020401, 1020402, 1051604, 2010101, 3010101, 3010104).',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.merc_pg)}</span>,
    valorOrdenacao: (d) => d.merc_pg || 0,
  },
  {
    key: 'desp_pg',
    titulo: 'Desp. paga',
    tooltip: 'DESP_PG: VLRBAIXA dos títulos RECDESP = -1 com natureza FORA da lista de mercadoria.',
    largura: 115,
    min: 85,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.desp_pg)}</span>,
    valorOrdenacao: (d) => d.desp_pg || 0,
  },
  {
    key: 'geral_pg',
    titulo: 'Total pago',
    tooltip:
      'Total pago = Merc. pago + Desp. paga. É a soma de VLRBAIXA de todos os títulos RECDESP = -1 do dia.',
    largura: 120,
    min: 90,
    alinhamento: 'right',
    render: (d) => (
      <span className="tabular-nums font-semibold text-red-700">{brl(d.geral_pg)}</span>
    ),
    valorOrdenacao: (d) => d.geral_pg || 0,
  },
  {
    key: 'saldo',
    titulo: 'Saldo do dia',
    tooltip:
      'Saldo do dia = Recebido − Total pago (o que efetivamente entrou menos o que efetivamente saiu).',
    largura: 125,
    min: 95,
    alinhamento: 'right',
    render: (d) => (
      <span
        className="tabular-nums font-bold inline-flex items-center gap-0.5 justify-end w-full"
        style={{ color: (d.saldo || 0) < 0 ? '#b91c1c' : '#047857' }}
      >
        {(d.saldo || 0) < 0 ? (
          <ArrowDownRight className="h-3 w-3" />
        ) : (
          <ArrowUpRight className="h-3 w-3" />
        )}
        {brl(d.saldo)}
      </span>
    ),
    valorOrdenacao: (d) => d.saldo || 0,
  },
  {
    key: 'receita_pd',
    titulo: 'Receita a receber',
    tooltip: 'RECEITA_GERAL_PD = Receita total − Recebida − Ajuste. É o que ainda não foi baixado.',
    largura: 140,
    min: 105,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.receita_pd)}</span>,
    valorOrdenacao: (d) => d.receita_pd || 0,
  },
  {
    key: 'geral_pd',
    titulo: 'Total a pagar',
    tooltip:
      'Total a pagar = Geral Total − Total pago − Geral Ajuste (o que ainda está aberto do lado a pagar).',
    largura: 130,
    min: 100,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.geral_pd)}</span>,
    valorOrdenacao: (d) => d.geral_pd || 0,
  },
  /**
   * COLUNAS COMPLETAS DO LAYOUT SANKHYA — 01/12/2026 (item 5c)
   * ===========================================================
   * O dono: "o SQL fornecido para fluxo de caixa não foi utilizado para exibir
   * conforme layout do Sankhya enviado como referência".
   *
   * O BACKEND já devolvia os 23 campos de cada dia, fiel ao SQL:
   *   RECEITA_GERAL_* (tot/pg/ajustes/pd), MERC_*, EFVCASA_*, DESP_*,
   *   GERAL_* e o SALDO.
   *
   * O FRONT exibia só 10. Faltavam justamente as colunas que o ERP mostra e
   * que respondem "quanto está em aberto" — Geral/Merc/EF/Desp em
   * Total · Ajuste · Aberto.
   *
   * As colunas abaixo completam o layout. Ficam DEPOIS das de movimento para
   * não empurrar Recebido/Pago para a direita, e todas são ocultáveis pelo
   * botão "Colunas".
   */
  {
    key: 'data_venc',
    titulo: 'Dt. Venc',
    tooltip: 'Data de vencimento (DTVENC) do dia.',
    largura: 105,
    min: 85,
    alinhamento: 'center',
    render: (d) => <span className="tabular-nums text-gray-600">{d.data || '—'}</span>,
    valorOrdenacao: (d) => d.data || '',
  },
  {
    key: 'geral_tot',
    titulo: 'Geral Total',
    tooltip:
      'Geral Total = Merc. Total + Desp. Total (soma de VLRDESDOB de todos os títulos RECDESP = -1).',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.geral_tot)}</span>,
    valorOrdenacao: (d) => d.geral_tot || 0,
  },
  {
    key: 'geral_ajustes',
    titulo: 'Geral Ajuste',
    tooltip: 'Geral Ajuste = Merc. Ajuste + Desp. Ajuste (juros + multa + desconto + IRRF).',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.geral_ajustes)}</span>,
    valorOrdenacao: (d) => d.geral_ajustes || 0,
  },
  {
    key: 'merc_tot',
    titulo: 'Merc. Total',
    tooltip: 'MERC_TOT: VLRDESDOB dos títulos RECDESP = -1 com natureza de mercadoria.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.merc_tot)}</span>,
    valorOrdenacao: (d) => d.merc_tot || 0,
  },
  {
    key: 'merc_ajustes',
    titulo: 'Merc. Ajuste',
    tooltip: 'MERC_AJUSTES: juros + multa + desconto + IRRF dos títulos de mercadoria.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.merc_ajustes)}</span>,
    valorOrdenacao: (d) => d.merc_ajustes || 0,
  },
  {
    key: 'merc_pd',
    titulo: 'Merc. Aberto',
    tooltip: 'Merc. Aberto = Merc. Total − Merc. Pago − Merc. Ajuste.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.merc_pd)}</span>,
    valorOrdenacao: (d) => d.merc_pd || 0,
  },
  /**
   * EF TOTAL — CASHFLOW c (21/12/2026). Era a coluna 'EFVCASA', título fora
   * do layout do ERP e parada no meio das colunas de receita. O ERP mostra
   * EF Total, EF Pago e EF Ajuste em sequência e os outros dois derivam dele.
   * Aqui ela ficou ao lado das irmãs, com o nome do ERP.
   */
  {
    key: 'efvcasa_tot',
    titulo: 'EF Total',
    tooltip:
      'EFVCASA_TOT: VLRDESDOB dos títulos de mercadoria com CODPARC 358, 359 ou 3239 (empresas do grupo).',
    largura: 118,
    min: 88,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.efvcasa_tot)}</span>,
    valorOrdenacao: (d) => d.efvcasa_tot || 0,
  },
  {
    key: 'efvcasa_pg',
    titulo: 'EF Pago',
    tooltip: 'EFVCASA_PG: VLRBAIXA dos títulos EFVCASA (CODPARC 358, 359, 3239).',
    largura: 118,
    min: 88,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-600">{brl(d.efvcasa_pg)}</span>,
    valorOrdenacao: (d) => d.efvcasa_pg || 0,
  },
  {
    key: 'efvcasa_ajustes',
    titulo: 'EF Ajuste',
    tooltip: 'EFVCASA_AJUSTES: juros + multa + desconto + IRRF dos títulos EFVCASA.',
    largura: 118,
    min: 88,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.efvcasa_ajustes)}</span>,
    valorOrdenacao: (d) => d.efvcasa_ajustes || 0,
  },
  {
    key: 'desp_tot',
    titulo: 'Desp. Total',
    tooltip:
      'DESP_TOT: VLRDESDOB dos títulos RECDESP = -1 com natureza fora da lista de mercadoria.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.desp_tot)}</span>,
    valorOrdenacao: (d) => d.desp_tot || 0,
  },
  {
    key: 'desp_ajustes',
    titulo: 'Desp. Ajuste',
    tooltip: 'DESP_AJUSTES: juros + multa + desconto + IRRF das despesas.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.desp_ajustes)}</span>,
    valorOrdenacao: (d) => d.desp_ajustes || 0,
  },
  {
    key: 'desp_pd',
    titulo: 'Desp. Aberto',
    tooltip: 'Desp. Aberto = Desp. Total − Desp. Pago − Desp. Ajuste.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.desp_pd)}</span>,
    valorOrdenacao: (d) => d.desp_pd || 0,
  },
  /**
   * COLUNAS DE CAPEX — 20/12/2026 (TAREFA CASHFLOW c).
   * ==================================================
   * O DONO: "ao clicar no filtro 'capex' entenda como grupos de natureza >= 302
   * e crie colunas na grade" + "siga o padrão total, aberto e pago".
   *
   * As três colunas existem para o modo Capex ter o que mostrar: antes ele
   * escondia receita/CMV e ficava sem número nenhum de investimento.
   * Entram logo depois de Desp. Aberto, para o olho seguir
   * Total → Ajuste → Aberto como nas outras famílias.
   */
  {
    key: 'capex_tot',
    titulo: 'Capex Total',
    tooltip:
      'CAPEX_TOT: VLRDESDOB das naturezas da árvore 3.00 menos 3.01 (estoque) — a mesma régua do card Investimentos.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-700">{brl(d.capex_tot)}</span>,
    valorOrdenacao: (d) => d.capex_tot || 0,
  },
  {
    key: 'capex_pg',
    titulo: 'Capex Pago',
    tooltip: 'CAPEX_PG: VLRBAIXA dos títulos de Capex.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-emerald-700">{brl(d.capex_pg)}</span>,
    valorOrdenacao: (d) => d.capex_pg || 0,
  },
  {
    key: 'capex_ajustes',
    titulo: 'Capex Ajuste',
    tooltip: 'CAPEX_AJUSTES: juros + multa + desconto + IRRF dos títulos de Capex.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.capex_ajustes)}</span>,
    valorOrdenacao: (d) => d.capex_ajustes || 0,
  },
  {
    key: 'capex_pd',
    titulo: 'Capex Aberto',
    tooltip: 'Capex Aberto = Capex Total − Capex Pago − Capex Ajuste.',
    largura: 128,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-gray-500">{brl(d.capex_pd)}</span>,
    valorOrdenacao: (d) => d.capex_pd || 0,
  },
  {
    key: 'receita_ajustes',
    titulo: 'Receita Ajuste',
    tooltip: 'RECEITA_GERAL_AJUSTES: juros + multa + desconto + IRRF dos títulos RECDESP = 1.',
    largura: 132,
    min: 95,
    alinhamento: 'right',
    render: (d) => <span className="tabular-nums text-amber-700">{brl(d.receita_ajustes)}</span>,
    valorOrdenacao: (d) => d.receita_ajustes || 0,
  },
]

export function CardFluxoCaixa({ ano, mes }: { ano: number; mes: number }) {
  /* ITEM 4 — 18/12/2026: titulo vindo do editor de colunas */
  const nome = useRotuloCard('casafruti-todos-cards')
  const [card, setCard] = useState<any>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarFluxo(`${BASE}?fluxo=card&ano=${ano}&mes=${mes}`)
      .then((d: any) => {
        if (!vivo) return
        setCard(d?.card || null)
      })
      .catch((e: any) => {
        if (!vivo) return
        const m = String(e?.message || e)
        setErro(
          /abort|timeout/i.test(m) ? 'Consulta demorou. Tente novamente.' : 'Falha ao carregar',
        )
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const cor = '#0369a1'
  const saldo = card?.mes?.saldo ?? null

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        disabled={carregando}
        className="w-full text-left bg-white rounded-xl border p-2.5 h-full min-h-[128px] flex flex-col hover:shadow-md transition-shadow disabled:opacity-60"
        style={{ borderColor: '#e5e7eb' }}
      >
        <div className="flex items-start gap-1.5 min-w-0">
          <span
            className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
            style={{ background: cor + '18', color: cor }}
          >
            <Wallet className="h-3 w-3" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-gray-900 leading-tight">
              {nome('fluxo', 'Fluxo de Caixa')}
            </div>
            <div className="text-[8.5px] text-gray-500 leading-tight">TGFFIN · recebido − pago</div>
          </div>
        </div>

        {carregando ? (
          <div className="flex-1 flex items-center mt-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
          </div>
        ) : erro ? (
          <div className="flex-1 flex items-center mt-1">
            <div className="text-[9px] text-red-600 leading-tight">{erro}</div>
          </div>
        ) : (
          <div className="flex-1 flex items-center mt-1">
            <div
              className="text-[13px] font-bold tabular-nums leading-tight"
              style={{ color: (saldo || 0) < 0 ? '#b91c1c' : '#047857' }}
            >
              {brlMil(saldo)}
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
              {brlMil(card?.ma?.saldo)}
            </div>
            {/*
              VARIAÇÃO COM BASE NEGATIVA — opção B (01/12/2026)
              ==================================================
              Percentual sobre base negativa inverte o sinal e mente. Medido:
                M.A -2.347.632,80 → mês 94.065,76 dava "-104%", parecendo
                queda, quando o saldo MELHOROU R$ 2,4 Mi.
              Quando a base é negativa, mostramos a DIFERENÇA EM R$; o
              percentual só aparece com base positiva.
            */}
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{
                color:
                  (card?.base_ma_negativa ? (card?.dif_ma ?? 0) : (card?.var_ma ?? 0)) >= 0
                    ? '#047857'
                    : '#b91c1c',
              }}
            >
              {card?.base_ma_negativa
                ? card?.dif_ma === null || card?.dif_ma === undefined
                  ? '—'
                  : (card.dif_ma >= 0 ? '+' : '') + brlMil(card.dif_ma)
                : pctTxt(card?.var_ma)}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              A.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {brlMil(card?.aa?.saldo)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{
                color:
                  (card?.base_aa_negativa ? (card?.dif_aa ?? 0) : (card?.var_aa ?? 0)) >= 0
                    ? '#047857'
                    : '#b91c1c',
              }}
            >
              {card?.base_aa_negativa
                ? card?.dif_aa === null || card?.dif_aa === undefined
                  ? '—'
                  : (card.dif_aa >= 0 ? '+' : '') + brlMil(card.dif_aa)
                : pctTxt(card?.var_aa)}
            </div>
          </div>
        </div>
      </button>

      {aberto && <DetalheFluxo ano={ano} mes={mes} onFechar={() => setAberto(false)} />}
    </>
  )
}

/**
 * GRUPO CASAFRUTI — 20/12/2026
 * ============================
 * Lista de empresas do grupo para o dropdown. A lista do N1 do Despesas só
 * traz empresa COM LANÇAMENTO no mês — a 15 (TIJUCA) não tem despesa em
 * dez/2026 e por isso desaparecia, contrariando o pedido do dono:
 *   "Empresas 2, 5 e 15 entram no card despesas e fluxo de caixas e nos
 *    totais (...) e também no dropdown".
 * Aqui as duas fontes se somam: o que tem movimento entra com o nome REAL do
 * ERP; o que não tem entra com "Empresa N" e valor zero.
 */
/**
 * MEMORIA DO ULTIMO FILTRO — 20/12/2026 (Rodada 3, item a)
 * =======================================================
 * O DONO: "N1 deve exibir e memorizar o ultimo filtro aplicado para
 * reexibicao sempre que o N1 for recarregado".
 *
 * Por que localStorage e nao o servidor: o filtro e uma PREFERENCIA DE TELA
 * do usuario logado, nao um dado da empresa. Guardar no banco exigiria
 * migration, regra de acesso e sincronizacao — para um valor que so faz
 * sentido naquele navegador. O projeto ja usa este mesmo padrao no
 * Desempenho (`casafruti_cache_v1:`), entao nao invento mecanismo novo.
 *
 * A chave leva `id` para que Despesas e Fluxo tenham memorias SEPARADAS:
 * escolher ADM ES no Fluxo nao pode mudar o Despesas.
 */
function lerFiltroSalvo(id: string): number | null {
  try {
    const s = window.localStorage.getItem('casafruti_filtro_v1:' + id)
    if (!s) return null
    const n = Number(s)
    return isFinite(n) && n > 0 ? n : null
  } catch (_) {
    return null
  }
}
function salvarFiltro(id: string, emp: number | null) {
  try {
    if (emp) window.localStorage.setItem('casafruti_filtro_v1:' + id, String(emp))
    else window.localStorage.removeItem('casafruti_filtro_v1:' + id)
  } catch (_) {
    /* localStorage bloqueado (modo privado/cota): o filtro simplesmente nao
       e memorizado. NAO pode derrubar a tela por causa de uma preferencia. */
  }
}

/**
 * FILTRO DE TIPO — 20/12/2026 (Rodada 4, item b3)
 * ===============================================
 * O DONO: filtro "tipo" com as opcoes "Receitas", "Despesas", "CMV", "Capex",
 * "Todos", VINCULADAS A RESPECTIVA COLUNA.
 *
 * O que isso significa na pratica: escolher um tipo NAO esconde LINHAS, e sim
 * as COLUNAS que nao pertencem aquela natureza de movimento. Assim a grade do
 * Fluxo fica legivel — hoje sao 21 colunas e quem quer so despesa tem de
 * cacar 4 delas no meio.
 *
 * MAPA POR SUFIXO (nao por nome de coluna): cada familia nasce do mesmo
 * prefixo do campo (`receita_*`, `desp_*`, `merc_*`), entao uma coluna nova
 * que siga a convencao entra no filtro sozinha.
 *
 * CAPEX: o Fluxo de Caixa nao tem coluna propria de capex — investimento vive
 * no card Investimentos (`?investimentos=`). Em vez de inventar coluna, o
 * filtro mostra o aviso de que o dado esta no outro card. Preferi dizer isso a
 * exibir uma grade vazia sem explicacao.
 */
type TipoFluxo = 'todos' | 'receitas' | 'despesas' | 'cmv' | 'capex'

const TIPOS_FLUXO: { id: TipoFluxo; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'receitas', rotulo: 'Receitas' },
  { id: 'despesas', rotulo: 'Despesas' },
  { id: 'cmv', rotulo: 'CMV' },
  { id: 'capex', rotulo: 'Capex' },
]

/** prefixos de campo que pertencem a cada tipo */
const PREFIXOS_TIPO: Record<Exclude<TipoFluxo, 'todos' | 'capex'>, string[]> = {
  receitas: ['receita_', 'efvcasa_'],
  despesas: ['desp_'],
  cmv: ['merc_'],
}

/**
 * CAPEX = GRUPO DE NATUREZA >= 302 — decisão do dono, 20/12/2026.
 * ==============================================================
 * O DONO: "ao clicar no filtro 'capex' entenda como grupos de natureza >= 302".
 *
 * Antes o botão Capex só mostrava um aviso de que investimento estava no card
 * Investimentos — não filtrava nada. Agora ele RESTRINGE as LINHAS: só os dias
 * que têm movimento nas naturezas de grupo >= 302.
 *
 * A régua usa o prefixo do código de natureza (CODGRUPONAT): 302xxxx em diante
 * é capex no plano de contas do grupo. Os grupos que o Despesas devolve vêm em
 * milhões (1040000, 1050000...), então a comparação é pelo PREFIXO de 3
 * dígitos — `>= 302` — e não pelo número inteiro, que nunca chegaria a 302.
 */
const CAPEX_MIN_GRUPO = 302

function ehNaturezaCapex(codgruponat: any): boolean {
  const c = String(codgruponat ?? '').replace(/\D/g, '')
  if (!c) return false
  /* código de 7 dígitos (1050000) → grupo = 3 primeiros (105) */
  const grupo = Number(c.length >= 5 ? c.slice(0, 3) : c)
  return isFinite(grupo) && grupo >= CAPEX_MIN_GRUPO
}

/**
 * Colunas FIXAS (nao pertencem a um tipo): dia, semana, data de vencimento,
 * saldo e os totais "geral" — que sao a soma de receita - despesa - cmv e
 * perdem o sentido se escondidos.
 */
const COLUNAS_SEMPRE = ['dia', 'semana', 'data_venc', 'saldo', 'geral_pg', 'geral_pd', 'geral_tot']

/**
 * O TIPO DE CADA COLUNA AGORA É DADO, NÃO CÓDIGO — 20/12/2026.
 * ==========================================================
 * DECISÃO DO DONO: "que o menu de colunas permita reclassificar qualquer
 * coluna em Receitas/Despesas/CMV/Capex — substituindo o mapa fixo por um
 * configurável e salvo somente pelo admin? SIM".
 *
 * O prefixo (`PREFIXOS_TIPO`) continua valendo como PADRÃO: coluna que
 * ninguém reclassificou, e toda coluna nova que o backend mandar, cai no
 * lugar de sempre. O que o admin reclassificar manda mais.
 */
const PREFIXOS_TEXTO: Record<string, string[]> = PREFIXOS_TIPO

function colunasDoTipo(
  tipo: TipoFluxo,
  todas: ColunaGrid<DiaFluxo>[],
  vinculos: Record<string, TipoColuna>,
): ColunaGrid<DiaFluxo>[] {
  if (tipo === 'todos') return todas
  /**
   * CAPEX DEIXOU DE SER EXCEÇÃO — 20/12/2026.
   * Antes esta linha fazia `tipo === 'capex'` devolver TODAS as colunas, e o
   * botão Capex só trocava o texto de um aviso. Agora ele filtra de verdade:
   * mostra as colunas `capex_*` e as fixas.
   */
  if (tipo === 'capex') {
    return todas.filter(
      (c) => COLUNAS_SEMPRE.indexOf(c.key) >= 0 || String(c.key).indexOf('capex_') === 0,
    )
  }
  return todas.filter((c) => {
    if (COLUNAS_SEMPRE.indexOf(c.key) >= 0) return true
    const t = tipoDaColuna(String(c.key), vinculos, PREFIXOS_TEXTO, COLUNAS_SEMPRE)
    return t === tipo
  })
}

const EMPRESAS_CASAFRUTI = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

function DetalheFluxo({ ano, mes, onFechar }: { ano: number; mes: number; onFechar: () => void }) {
  const [dias, setDias] = useState<DiaFluxo[]>([])
  /**
   * FAIXA DE DATAS — 20/12/2026 (decisão 1 do dono).
   * ================================================
   * "faça o calendário com range de datas somente nos cards 'despesas' e
   * 'fluxo de caixa'". Aqui as LINHAS são dias, então a faixa filtra linha —
   * é o caso em que o range faz diferença de verdade.
   *
   * Filtro de APRESENTAÇÃO: a rota continua trazendo o mês inteiro (o total do
   * rodapé é recalculado sobre o que está na tela, em `totais`). Nada de
   * segunda requisição, nada de cache diferente.
   */
  const [range, setRange] = useState<RangeDatas | null>(null)
  /**
   * CAMPO DE DATA DO FILTRO — TAREFA CASHFLOW d, 21/12/2026.
   * =====================================================
   * "inclua flag para indicar se o filtro periodo refere-se a data de
   *  vencimento ou data de negociacao do titulo, sendo permitido somente
   *  marcar uma opcao".
   *
   * E UM SEGMENTED CONTROL de duas opcoes, nao dois checkboxes: assim e
   * fisicamente impossivel marcar as duas. Clicar na que ja esta ativa nao
   * desmarca — sempre ha exatamente uma escolhida.
   *
   * 'venc' e o padrao (comportamento historico do card).
   */
  const [campoData, setCampoData] = useState<'venc' | 'data' | 'baixa'>('venc')
  /** TELA RESUMO — item e */
  const [resumoAberto, setResumoAberto] = useState(false)
  const diasVisiveis = range
    ? dias.filter((d) => {
        const k = String(d.data || '')
        return k >= range.de && k <= range.ate
      })
    : dias
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [maximizado, setMaximizado] = useState(false)
  /**
   * FILTRO DE LOJA — 20/12/2026
   * ==========================
   * O DONO: "filtro Loja com dropdown exatamente igual ao do N1 do card
   * Faturamento, porém incluindo empresas 2, 5 e 15".
   *
   * A lista NÃO é fixa no código: vem da rota do próprio Despesas (N1), que
   * devolve todas as empresas que têm lançamento — inclusive ADM RJ (2),
   * ADM ES (5) e TIJUCA (15). Loja nova no ERP aparece sozinha. Se a rota
   * falhar, o dropdown mostra só "Todas as lojas" e a tela continua.
   */
  const [lojas, setLojas] = useState<{ codemp: number; nome: string }[]>([])
  /**
   * ESTADO INICIAL VEM DO ULTIMO FILTRO — item a.
   * A leitura e sincrona no primeiro render: a tela ja abre no recorte que o
   * usuario deixou, sem piscar "Todas as lojas" e trocar depois.
   */
  const [emp, setEmp] = useState<number | null>(() => lerFiltroSalvo('fluxo-caixa'))
  const [abreLoja, setAbreLoja] = useState(false)
  const [colunasAberto, setColunasAberto] = useState(false)
  /**
   * PAINEL "TIPOS" — 20/12/2026.
   * Separado do "Colunas" de proposito: o de colunas mexe em exibir/renomear
   * (dentro do GridConfiguravel, por usuario); este mexe na CLASSIFICACAO da
   * coluna em Receitas/Despesas/CMV/Capex, que o dono decidiu ser do admin.
   */
  const [tiposAberto, setTiposAberto] = useState(false)
  /**
   * TIPO TAMBEM E MEMORIZADO (item b3 + item a): quem trabalha olhando so
   * despesa nao deve reescolher isso a cada abertura.
   */
  const [tipo, setTipo] = useState<TipoFluxo>(() => {
    try {
      const s = window.localStorage.getItem('casafruti_tipofluxo_v1')
      return (s as TipoFluxo) || 'todos'
    } catch (_) {
      return 'todos'
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem('casafruti_tipofluxo_v1', tipo)
    } catch (_) {
      /* preferencia nao memorizada; a tela continua */
    }
  }, [tipo])

  /**
   * VINCULO COLUNA -> TIPO, SALVO PELO ADMIN — 20/12/2026.
   * =====================================================
   * Ler no primeiro render (sincrono) evita a tela abrir com a classificacao
   * padrao e trocar depois. O evento `pge:vinculo-tipo` faz o editor e a
   * grade conversarem ao vivo, no mesmo padrao do `pge:grid-config`.
   */
  const [vinculos, setVinculos] = useState<Record<string, TipoColuna>>(() =>
    lerVinculos('fluxo-caixa'),
  )
  useEffect(() => {
    const recarregar = () => setVinculos(lerVinculos('fluxo-caixa'))
    window.addEventListener(EVENTO_VINCULO, recarregar)
    return () => window.removeEventListener(EVENTO_VINCULO, recarregar)
  }, [])
  /**
   * QUEM E' ADMIN — 20/12/2026 (corrigido na mesma rodada).
   * `useAuth()` NAO devolve `grupoNome`: o contexto tem user, isAuthenticated,
   * loading, timeoutMin, setTimeoutMin, signIn, signOut. O criterio de admin
   * deste projeto e' `window.__pgeIsAdmin`, gravado pelo `use-auth` ao montar a
   * sessao (o mesmo que o `GridConfiguravel` usa para o padrao das grades).
   * Ler o objeto errado deixaria o botao "Tipos" escondido para o proprio admin.
   */
  const ehAdmin = typeof window !== 'undefined' && (window as any).__pgeIsAdmin === true

  const colunasVisiveisTipo = colunasDoTipo(tipo, COLUNAS_DIA, vinculos)

  /**
   * EDITOR DE VINCULO COLUNA -> TIPO — 20/12/2026.
   * ==============================================
   * Uma linha por coluna da grade, tres botoes (Receitas/Despesas/CMV) e o
   * caminho de volta ao padrao. Coluna que esta em COLUNAS_SEMPRE (dia, semana,
   * saldo, totais "geral") nao aparece com botoes: ela nao pertence a tipo
   * nenhum e escondê-la mudaria a conta, entao o painel diz isso na cara.
   *
   * O que o admin escolher aqui grava em `casafruti_vinculotipo_v1:fluxo-caixa`
   * e vale no mesmo instante — `avisarMudancaVinculo` faz a grade reler.
   */
  const painelTipos =
    tiposAberto && ehAdmin ? (
      <div className="mb-2 rounded-md border border-teal-200 bg-teal-50/40 p-2">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-semibold text-teal-800">
            Classificar coluna por tipo
          </span>
          <span className="text-[10px] text-gray-500">
            vale para o filtro de tipo desta tela · padrão = prefixo do nome
          </span>
          <button
            type="button"
            onClick={() => setTiposAberto(false)}
            className="ml-auto text-[10px] text-gray-500 hover:underline"
          >
            fechar
          </button>
        </div>
        <div className="grid grid-cols-2 gap-x-6">
          {COLUNAS_DIA.map((c: ColunaGrid<DiaFluxo>) => {
            const k = String(c.key)
            const fixa = COLUNAS_SEMPRE.indexOf(k) >= 0
            const atual = tipoDaColuna(k, vinculos, PREFIXOS_TEXTO, COLUNAS_SEMPRE)
            return (
              <div key={k} className="flex items-center gap-1 border-b border-teal-100 py-0.5">
                <span className="w-36 shrink-0 truncate text-[11px] text-gray-700" title={c.titulo}>
                  {c.titulo}
                </span>
                {fixa ? (
                  <span className="text-[10px] text-gray-400">sempre visível</span>
                ) : (
                  <>
                    {TIPOS_COLUNA.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          salvarVinculo('fluxo-caixa', k, t.id, ehAdmin)
                          avisarMudancaVinculo()
                        }}
                        className={
                          'rounded px-1.5 py-0.5 text-[10px] ' +
                          (atual === t.id
                            ? 'bg-teal-600 font-semibold text-white'
                            : 'bg-white text-gray-600 hover:bg-teal-100')
                        }
                      >
                        {t.rotulo}
                      </button>
                    ))}
                    {vinculos[k] && (
                      <button
                        type="button"
                        onClick={() => {
                          salvarVinculo('fluxo-caixa', k, null, ehAdmin)
                          avisarMudancaVinculo()
                        }}
                        className="text-[9px] text-teal-700 underline"
                        title="Volta a valer o prefixo do nome da coluna"
                      >
                        padrão
                      </button>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    ) : null

  /* persiste a cada mudanca, inclusive o "Todas as lojas" (que limpa) */
  useEffect(() => {
    salvarFiltro('fluxo-caixa', emp)
  }, [emp])

  useEffect(() => {
    let vivo = true
    buscarFluxo(`/backend/v1/casafruti/grupos-arvore?despesas=n1&ano=${ano}&mes=${mes}&todasemp=1`)
      .then((d: any) => {
        if (!vivo) return
        const arr = (d?.n1 || []) as any[]
        const vistas: { codemp: number; nome: string }[] = arr
          .map((x: any) => ({ codemp: Number(x.codemp), nome: String(x.loja || '') }))
          .filter((x: { codemp: number }) => x.codemp > 0)
        const tem = new Set(vistas.map((x) => x.codemp))
        for (const ce of EMPRESAS_CASAFRUTI) {
          if (!tem.has(ce)) vistas.push({ codemp: ce, nome: 'Empresa ' + ce })
        }
        vistas.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
        setLojas(vistas)
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [ano, mes])

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    /**
     * CAPEX FILTRA A CONSULTA — 20/12/2026 (item c).
     * Com `?capex=1` a rota soma SO as naturezas de grupo >= 302, entao as
     * linhas e os totais do modo Capex sao so investimento. `tipo` entra nas
     * dependencias: trocar o filtro refaz a busca em vez de so esconder
     * coluna — era o que faltava para o botao significar alguma coisa.
     */
    const urlFluxo =
      `${BASE}?fluxo=dia&ano=${ano}&mes=${mes}` +
      (emp ? '&empresa=' + emp : '') +
      (tipo === 'capex' ? '&capex=1' : '') +
      /* CAMPO DE DATA — item d: a rota decide DTVENC x DTNEG por aqui */
      (campoData === 'data' ? '&campo=data' : campoData === 'baixa' ? '&campo=baixa' : '')
    buscarFluxo(urlFluxo)
      .then((d: any) => {
        if (!vivo) return
        setDias(d?.dias || [])
      })
      .catch((e: any) => {
        if (vivo) setErro(String(e?.message || e).slice(0, 120))
      })
      .finally(() => {
        if (vivo) setCarregando(false)
      })
    return () => {
      vivo = false
    }
  }, [ano, mes, emp, tipo, campoData])

  /**
   * O RODAPE SOMA O QUE ESTA NA TELA — 20/12/2026.
   * ==============================================
   * MEDIDO na tela com a faixa 01/12–10/12: a grade mostrou 10 dias e o
   * rodape continuou dizendo `TOTAL (31)` com a soma do MES. O filtro de
   * linha funcionava; o rodape e' que lia `dias` em vez de `diasVisiveis`.
   * Numero que nao fecha com a lista e' pior que numero nenhum.
   */
  const soma = (campo: keyof DiaFluxo) =>
    diasVisiveis.reduce((a, d) => a + (Number(d[campo]) || 0), 0)

  /**
   * DRILLDOWN PADRÃO — item 0 (01/12/2026)
   * O Fluxo tem um nível só (dias), então a trilha é só a raiz.
   */
  return (
    <DrilldownModal
      titulo="Fluxo de Caixa — Casafruti"
      subtitulo={
        'TGFFIN por ' +
        (campoData === 'data' ? 'negociação' : campoData === 'baixa' ? 'baixa' : 'vencimento') +
        ' · receita × mercadoria × despesa'
      }
      trilha={[{ label: 'Movimento diário' }]}
      onFechar={onFechar}
      carregando={carregando}
      rotuloCarregando="Carregando o movimento do dia a dia"
      erro={erro}
      rodape={
        <>
          Fonte: TGFFIN (RECDESP -1/1, sem provisão, VLRDESDOB &gt; 0) · por{' '}
          {campoData === 'data'
            ? 'DTNEG (negociação)'
            : campoData === 'baixa'
              ? 'DHBAIXA (baixa)'
              : 'DTVENC (vencimento)'}{' '}
          · mercadoria = naturezas 1020401/1020402/1051604/2010101/3010101/3010104
        </>
      }
    >
      <div>
        {painelTipos}
        {/* FILTRO DE LOJA — 20/12/2026. Lista real, sem hardcode. */}
        <div className="mb-2 flex items-center gap-2">
          {/**
           * BOTAO UNICO DE COLUNAS — 20/12/2026 (Rodada 3, item c)
           * O DONO: "botao menu de colunas no canto superior direito
           * imediatamente acima da grade para ocultar/exibir/renomear/editar
           * /vincular tipo de colunas".
           *
           * O painel JA EXISTIA dentro do `GridConfiguravel`, preso a um
           * estado interno que nenhum botao abria. A grade aceita controle
           * externo (`menuColunas` + `onFecharColunas`); este botao e o
           * gatilho que faltava. `ml-auto` o coloca no canto direito.
           */}
          {/**
           * FILTRO DE TIPO — item b3. Segmented control em vez de dropdown:
           * sao 5 opcoes curtas e o dono quer ver qual esta ativa sem abrir
           * nada. Cada botao liga/desliga colunas, nunca esconde linhas.
           */}
          <div className="inline-flex overflow-hidden rounded-md border border-gray-300">
            {TIPOS_FLUXO.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTipo(t.id)}
                title={
                  t.id === 'capex'
                    ? 'Capex nao tem coluna no Fluxo de Caixa — veja o card Investimentos'
                    : 'Mostrar apenas as colunas de ' + t.rotulo.toLowerCase()
                }
                className={
                  'px-2.5 py-1 text-[11px] transition-colors ' +
                  (tipo === t.id
                    ? 'bg-teal-600 font-semibold text-white'
                    : 'bg-white text-gray-700 hover:bg-gray-50')
                }
              >
                {t.rotulo}
              </button>
            ))}
          </div>
          {/*
            BOTAO RESUMO — TAREFA CASHFLOW e (21/12/2026).
            "ao clicar no botao 'resumo' que ficara a esquerda do botao
             'coluna'". Por isso ele vem ANTES do Colunas no DOM e o
             `ml-auto` (que empurra o grupo para a direita) fica nele: os
             quatro — Resumo, Colunas, Tipos, Periodo, Loja — andam juntos.
          */}
          <button
            type="button"
            onClick={() => setResumoAberto(true)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
            title="Resumo do ano: mes x tipo (Todos, CMV, Despesas, Receitas, Capex)"
          >
            <span aria-hidden>▤</span>
            Resumo
          </button>
          <button
            type="button"
            onClick={() => setColunasAberto((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
            title="Mostrar, ocultar e renomear colunas"
          >
            <span aria-hidden>▦</span>
            Colunas
          </button>
          {ehAdmin && (
            <button
              type="button"
              onClick={() => setTiposAberto((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
              title="Classificar cada coluna em Receitas, Despesas, CMV ou Capex"
            >
              <span aria-hidden>⇄</span>
              Tipos
            </button>
          )}
          <FiltroPeriodoRange
            valor={range}
            onMudar={setRange}
            ano={ano}
            mes={mes}
            rotulo="Período"
          />
          {/*
            FLAG DE CAMPO DE DATA — TAREFA CASHFLOW d (21/12/2026).
            "sendo permitido somente marcar uma opcao, ou seja, se marcar data
             de vencimento, deve-se desmarcar data de negociacao e vice-versa".
            Segmented control de 2 botoes: um sempre ativo, o outro nunca
            junto. Clicar no ativo nao desmarca (nao existe "nenhum").
          */}
          <div
            className="inline-flex overflow-hidden rounded-md border border-gray-300"
            title="O filtro Período conta pela data de vencimento ou pela data de negociação do título"
          >
            <span className="flex items-center bg-gray-50 px-2 text-[11px] text-gray-500">
              Data:
            </span>
            <button
              type="button"
              onClick={() => setCampoData('venc')}
              className={
                'px-2.5 py-1 text-[11px] transition-colors ' +
                (campoData === 'venc'
                  ? 'bg-teal-600 font-semibold text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50')
              }
            >
              Vencimento
            </button>
            <button
              type="button"
              onClick={() => setCampoData('data')}
              className={
                'px-2.5 py-1 text-[11px] transition-colors ' +
                (campoData === 'data'
                  ? 'bg-teal-600 font-semibold text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50')
              }
            >
              Negociação
            </button>
            {/* TERCEIRA OPCAO — DATA DE BAIXA. No Sankhya e' DHBAIXA (data+hora):
                nao existe DTBAIXA, medi as colunas de TGFFIN antes de escrever. */}
            <button
              type="button"
              onClick={() => setCampoData('baixa')}
              className={
                'px-2.5 py-1 text-[11px] transition-colors ' +
                (campoData === 'baixa'
                  ? 'bg-teal-600 font-semibold text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50')
              }
            >
              Baixa
            </button>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAbreLoja((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
            >
              <span className="text-gray-500">Loja:</span>
              <span className="max-w-[190px] truncate font-medium">
                {emp
                  ? lojas.find((l) => l.codemp === emp)?.nome || 'Loja ' + emp
                  : 'Todas as lojas'}
              </span>
              <span className="text-gray-400">▾</span>
            </button>
            {abreLoja && (
              <div className="absolute z-30 mt-1 max-h-72 w-64 overflow-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setEmp(null)
                    setAbreLoja(false)
                  }}
                  className={
                    'flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-teal-50 ' +
                    (emp === null ? 'font-semibold text-teal-700' : 'text-gray-700')
                  }
                >
                  Todas as lojas
                </button>
                {lojas.map((l) => (
                  <button
                    key={l.codemp}
                    type="button"
                    onClick={() => {
                      setEmp(l.codemp)
                      setAbreLoja(false)
                    }}
                    className={
                      'flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-teal-50 ' +
                      (emp === l.codemp ? 'font-semibold text-teal-700' : 'text-gray-700')
                    }
                  >
                    <span className="truncate">
                      <span className="mr-1.5 tabular-nums text-gray-400">{l.codemp}</span>
                      {l.nome}
                    </span>
                    {emp === l.codemp && <span className="text-teal-600">✓</span>}
                  </button>
                ))}
                {!lojas.length && (
                  <div className="px-3 py-2 text-[11px] text-gray-400">Carregando lojas…</div>
                )}
              </div>
            )}
          </div>
          {emp !== null && (
            <span className="text-[10.5px] text-gray-500">
              recorte de uma loja — o rodapé reflete só ela
            </span>
          )}
        </div>
        {tipo === 'capex' && (
          /**
           * AVISO DO CAPEX — 20/12/2026, terceira versão.
           * O filtro agora FILTRA e a grade tem colunas de Capex (Total, Pago,
           * Ajuste e Aberto). O texto passa a ser só uma nota do que é a régua
           * e, quando vazio, a explicação honesta.
           */
          <div
            className="mb-2 rounded-md border px-3 py-1.5 text-[10.5px] leading-tight"
            style={{ background: '#fffbeb', color: '#92400e', borderColor: '#fde68a' }}
          >
            {diasVisiveis.length === 0
              ? 'Capex = grupos de natureza 302 em diante (árvore 3.00 menos 3.01). Nenhum lançamento no período.'
              : 'Capex = grupos de natureza 302 em diante (árvore 3.00 menos 3.01), a mesma régua do card '}
            {diasVisiveis.length > 0 && <strong>Investimentos</strong>}
            {diasVisiveis.length > 0 && '.'}
          </div>
        )}{' '}
        {/*
          RESUMO NO MESMO NIVEL — item e (21/12/2026).
          O dono: "ao clicar no botao resumo, a tela resumo deve ser aberta no
          mesmo nivel, ao inves de abrir tela sobreposta". Entao o Resumo NAO e'
          mais um overlay: quando aberto, ele SUBSTITUI a grade do Fluxo aqui
          dentro, e o "Fechar" dele devolve a grade diaria.
        */}
        {resumoAberto && (
          <ResumoFluxo
            ano={ano}
            mes={mes}
            emp={emp}
            campo={campoData}
            /* o periodo marcado no card vale tambem dentro do Resumo */
            range={range}
            onFechar={() => setResumoAberto(false)}
          />
        )}
        {!resumoAberto && (
          <GridConfiguravel
            generico={null as unknown as DiaFluxo}
            id="casafruti-fluxo-dia"
            colunas={colunasVisiveisTipo}
            linhas={diasVisiveis}
            menuColunas={colunasAberto}
            onFecharColunas={() => setColunasAberto(false)}
            /**
             * ALTURA DA GRADE — 20/12/2026 (Rodada 3, item e)
             * ===============================================
             * Era `560` fixo. MEDIDO no Chrome: numa viewport de 633 px de
             * altura a grade ja rola dentro (tabela 1019 px), mas numa tela
             * de 1080 px sobram ~380 px vazios embaixo — a grade nao ocupa o
             * espaco disponivel.
             *
             * `calc(100vh - 230px)` acompanha a tela: desconta o cabecalho do
             * modal (~90), a barra de filtros (~40), o rodape (~70) e uma
             * folga. Em tela pequena continua rolando; em tela grande
             * preenche.
             */
            alturaMax={Math.max(320, window.innerHeight - 230)}
            /**
             * GRIFO DA DATA ATUAL — CASHFLOW a (21/12/2026): salmão claro na
             * linha inteira, para achar o dia de hoje sem varrer a grade.
             */
            corLinha={(d) => {
              try {
                const agora = new Date()
                const iso =
                  agora.getFullYear() +
                  '-' +
                  String(agora.getMonth() + 1).padStart(2, '0') +
                  '-' +
                  String(agora.getDate()).padStart(2, '0')
                return String(d.data || '').slice(0, 10) === iso ? '#FFE4E1' : undefined
              } catch (_) {
                return undefined
              }
            }}
            chaveLinha={(d, i) => d.data + '-' + i}
            vazio="Nenhum lançamento no período."
            rodapePorColuna={{
              dia: `TOTAL (${diasVisiveis.length})`,
              semana: '',
              data_venc: '',
              receita_pg: brl(soma('receita_pg')),
              merc_pg: brl(soma('merc_pg')),
              desp_pg: brl(soma('desp_pg')),
              geral_pg: brl(soma('geral_pg')),
              saldo: brl(soma('saldo')),
              receita_pd: brl(soma('receita_pd')),
              geral_pd: brl(soma('geral_pd')),
              efvcasa_tot: brl(soma('efvcasa_tot')),
              // colunas completas do layout Sankhya (item 5c)
              geral_tot: brl(soma('geral_tot')),
              geral_ajustes: brl(soma('geral_ajustes')),
              merc_tot: brl(soma('merc_tot')),
              merc_ajustes: brl(soma('merc_ajustes')),
              merc_pd: brl(soma('merc_pd')),
              efvcasa_pg: brl(soma('efvcasa_pg')),
              efvcasa_ajustes: brl(soma('efvcasa_ajustes')),
              desp_tot: brl(soma('desp_tot')),
              desp_ajustes: brl(soma('desp_ajustes')),
              desp_pd: brl(soma('desp_pd')),
              receita_ajustes: brl(soma('receita_ajustes')),
              /**
               * CAPEX TAMBÉM TEM RODAPÉ — CASHFLOW b (21/12/2026).
               * Esta lista é escrita à mão: quando as 4 colunas de Capex
               * entraram na grade, as chaves ficaram faltando aqui e a coluna
               * saía vazia no rodapé.
               */
              capex_tot: brl(soma('capex_tot')),
              capex_pg: brl(soma('capex_pg')),
              capex_ajustes: brl(soma('capex_ajustes')),
              capex_pd: brl(soma('capex_pd')),
            }}
          />
        )}
      </div>
    </DrilldownModal>
  )
}
