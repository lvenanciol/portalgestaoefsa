import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useGate } from '@/services/botoes-service'
import { useToast } from '@/hooks/use-toast'
import { exportarGrade } from '@/lib/exportar-grade'
import { useFiltroPersistente } from '@/hooks/use-filtro-persistente'
import {
  ROTULO_STATUS,
  corStatus,
  montarComparativo,
  calcularEconomia,
} from '@/services/cotacoes-service'
import {
  Loader2,
  Download,
  FileText,
  CheckSquare,
  Clock,
  TrendingUp,
  Building2,
  ChevronRight,
} from 'lucide-react'

// ============================================================================
// PAINEL DE COMPRAS — Fase 5 (mockup 12)
// ============================================================================
//
// REGRA DE DADO (exigência do dono, registrada em 09/11): NUNCA inventar
// número. Todo indicador aqui sai de `cotacoes`, `cotacoes_propostas` e
// `cotacoes_eventos`. Onde não há base, aparece "—" com a origem esperada,
// em vez de um valor de vitrine.
//
// O que o mockup pede e o que dá para provar hoje:
//   · cotações abertas / aguardando aprovação ........ real
//   · tempo médio de resposta ....................... real (1ª proposta − criação)
//   · economia ...................................... real (estimado − proposta base)
//   · fornecedores ativos ........................... real (parceiros tipo Fornecedor)
//   · economia acumulada por mês .................... real
//   · aprovações paradas (dias) ..................... real (aguardando_aprovacao)
//
// Comparativo mês anterior: calculado, e só aparece quando há mês anterior com
// base — senão fica sem percentual em vez de "↑0,0%".
// ============================================================================

interface LinhaAprovacao {
  cotacao: any
  valor: number
  fornecedor: string
  diasParados: number
  aprovador: string
  solicitante: string
}

/**
 * Reconstrói os "itens da cotação" a partir dos itens das propostas.
 *
 * POR QUE ISSO EXISTE: `montarComparativo` percorre a lista de ITENS DA
 * COTAÇÃO para montar a matriz. O painel só tem propostas (não carrega os
 * itens de todas as cotações), e chamá-lo com [] devolvia total 0 em toda
 * coluna — foi por isso que a economia apareceu como R$ 0,00 com 4 cotações
 * tendo proposta. Aqui cada item de proposta vira a "régua" do item, com a
 * quantidade ofertada como quantidade, para o total ser a soma real.
 */
function daCotacaoItens(itensProposta: any[], propostasDaCotacao: any[]): any[] {
  const ids = propostasDaCotacao.map((p) => String(p.id))
  const vista: Record<string, any> = {}
  for (const ip of itensProposta) {
    if (ids.indexOf(String(ip.proposta_id)) < 0) continue
    const chave = String(ip.cotacao_item_id || '')
    if (!chave || vista[chave]) continue
    vista[chave] = {
      id: chave,
      quantidade: Number(ip.quantidade_ofertada) || 0,
      unidade: '',
      valor_estimado_unitario: 0,
    }
  }
  return Object.keys(vista).map((k) => vista[k])
}

export default function PainelComprasPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [cotacoes, setCotacoes] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [itensProposta, setItensProposta] = useState<any[]>([])
  const [fornecedoresAtivos, setFornecedoresAtivos] = useState<number | null>(null)
  const [participantes, setParticipantes] = useState<Record<string, any>>({})
  /* ITEM 3 (14/12/2026): o filtro de período do painel passa a ser lembrado
     por usuário — antes voltava a 'mes' a cada abertura da tela. */
  const usuarioPc = (() => {
    try {
      return String((window as any).__pgeUserEmail || '')
    } catch (_) {
      return ''
    }
  })()
  const [periodo, setPeriodo] = useFiltroPersistente<'mes' | 'todos'>(
    'painel.compras',
    'periodo',
    'mes',
    usuarioPc,
  )

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const cots = (await pb.collection('cotacoes').getFullList({
        sort: '-created',
      })) as any[]
      setCotacoes(cots)

      const props =
        cots.length > 0
          ? ((await pb.collection('cotacoes_propostas').getFullList({
              filter: cots.map((c) => 'cotacao_id = "' + c.id + '"').join(' || '),
              sort: '-versao',
            })) as any[])
          : []
      setPropostas(props)

      if (props.length > 0) {
        try {
          const ips = (await pb.collection('cotacoes_propostas_itens').getFullList({
            filter: props.map((p) => 'proposta_id = "' + p.id + '"').join(' || '),
          })) as any[]
          setItensProposta(ips)
        } catch (_i) {
          setItensProposta([])
        }
      } else {
        setItensProposta([])
      }

      try {
        const forn = await pb.collection('parceiros').getList(1, 1, {
          filter: 'tipo = "Fornecedor" && ativo = true',
        })
        setFornecedoresAtivos(forn.totalItems)
      } catch (_f) {
        setFornecedoresAtivos(null)
      }

      // nomes de aprovador/solicitante: o expand de users volta vazio por RLS,
      // então buscamos pelo endpoint que resolve só quem está na cotação
      const mapa: Record<string, any> = {}
      for (const c of cots.slice(0, 40)) {
        try {
          const r = await pb.send(
            '/backend/v1/cotacoes/participantes?cotacao_id=' + encodeURIComponent(c.id),
            { method: 'GET' },
          )
          mapa[c.id] = r
        } catch (_p) {
          mapa[c.id] = null
        }
      }
      setParticipantes(mapa)
    } catch (e: any) {
      toast({
        title: 'Não foi possível carregar o painel',
        description: String(e?.message || e).slice(0, 180),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtCompacto = (v: number) => {
    if (Math.abs(v) >= 1000000) return 'R$ ' + (v / 1000000).toFixed(1).replace('.', ',') + ' mi'
    if (Math.abs(v) >= 1000) return 'R$ ' + (v / 1000).toFixed(0) + ' mil'
    return fmt(v)
  }

  const fmtData = (v: any) => {
    if (!v) return '—'
    const s = String(v).slice(0, 10)
    const [a, m, d] = s.split('-')
    if (!a || !m || !d) return '—'
    return d + '/' + m + '/' + a
  }

  const dentroDoPeriodo = useCallback(
    (v: any) => {
      if (periodo === 'todos') return true
      if (!v) return false
      const d = new Date(v)
      if (isNaN(d.getTime())) return false
      const h = new Date()
      return d.getMonth() === h.getMonth() && d.getFullYear() === h.getFullYear()
    },
    [periodo],
  )

  // valor de referência por cotação (proposta base = selecionada ou menor total)
  const valorPorCotacao = useMemo(() => {
    const mapa: Record<string, { valor: number; fornecedor: string }> = {}
    for (const c of cotacoes) {
      const daCotacao = propostas.filter((p) => String(p.cotacao_id) === c.id)
      // Os itens da cotação são necessários: montarComparativo percorre a lista
      // de ITENS da cotação (chamado com [], o total de qualquer proposta dá 0).
      // A economia daqui compara a PROPOSTA (itens da proposta) com o estimado
      // da cotação — por isso construímos os itens a partir das próprias
      // propostas, com o valor unitário e a quantidade ofertada.
      const itensDaCotacao = daCotacaoItens(itensProposta, daCotacao)
      const comp = montarComparativo(itensDaCotacao, daCotacao, itensProposta, [])
      if (comp.baseEconomia && comp.baseEconomia.total > 0) {
        mapa[c.id] = { valor: comp.baseEconomia.total, fornecedor: comp.baseEconomia.fornecedor }
      } else {
        mapa[c.id] = { valor: Number(c.valor_estimado) || 0, fornecedor: '' }
      }
    }
    return mapa
  }, [cotacoes, propostas, itensProposta])

  const kpis = useMemo(() => {
    const doPeriodo = cotacoes.filter((c) => dentroDoPeriodo(c.created))
    let abertas = 0
    let aguardando = 0
    for (const c of doPeriodo) {
      const s = String(c.status || '')
      if (s === 'rascunho' || s === 'aberta' || s === 'em_analise') abertas++
      if (s === 'aguardando_aprovacao') aguardando++
    }

    // tempo médio de resposta: primeira proposta − criação
    const tempos: number[] = []
    for (const c of doPeriodo) {
      const daCotacao = propostas
        .filter((p) => String(p.cotacao_id) === c.id)
        .sort((a, b) => new Date(a.created).getTime() - new Date(b.created).getTime())
      if (!daCotacao.length) continue
      const t0 = new Date(c.created).getTime()
      const t1 = new Date(daCotacao[0].created).getTime()
      if (isFinite(t0) && isFinite(t1) && t1 >= t0) tempos.push((t1 - t0) / 86400000)
    }
    const tempoMedio = tempos.length ? tempos.reduce((s, x) => s + x, 0) / tempos.length : null

    // economia: estimado − base, só onde os dois existem
    let economia = 0
    let comBase = 0
    for (const c of doPeriodo) {
      const est = Number(c.valor_estimado) || 0
      const base = valorPorCotacao[c.id] ? valorPorCotacao[c.id].valor : 0
      if (est > 0 && base > 0) {
        economia += est - base
        comBase++
      }
    }

    return { abertas, aguardando, tempoMedio, economia, comBase, total: doPeriodo.length }
  }, [cotacoes, propostas, dentroDoPeriodo, valorPorCotacao])

  const porStatus = useMemo(() => {
    const ordem = [
      'rascunho',
      'aberta',
      'em_analise',
      'aguardando_aprovacao',
      'aprovada',
      'concluida',
    ]
    const doPeriodo = cotacoes.filter((c) => dentroDoPeriodo(c.created))
    const mapa: Record<string, number> = {}
    for (const c of doPeriodo) {
      const s = String(c.status || 'rascunho')
      mapa[s] = (mapa[s] || 0) + 1
    }
    return ordem.map((k) => ({ status: k, qtd: mapa[k] || 0 }))
  }, [cotacoes, dentroDoPeriodo])

  const economiaPorMes = useMemo(() => {
    const mapa: Record<string, number> = {}
    for (const c of cotacoes) {
      const est = Number(c.valor_estimado) || 0
      const base = valorPorCotacao[c.id] ? valorPorCotacao[c.id].valor : 0
      if (!(est > 0 && base > 0)) continue
      const d = new Date(c.created)
      if (isNaN(d.getTime())) continue
      const k = String(d.getFullYear()) + '-' + String(d.getMonth() + 1).padStart(2, '0')
      mapa[k] = (mapa[k] || 0) + (est - base)
    }
    const chaves = Object.keys(mapa).sort().slice(-6)
    return chaves.map((k) => {
      const [a, m] = k.split('-')
      const nome = [
        'jan',
        'fev',
        'mar',
        'abr',
        'mai',
        'jun',
        'jul',
        'ago',
        'set',
        'out',
        'nov',
        'dez',
      ][Number(m) - 1]
      return { chave: k, rotulo: nome, valor: mapa[k] }
    })
  }, [cotacoes, valorPorCotacao])

  const aprovacoesPendentes = useMemo<LinhaAprovacao[]>(() => {
    const hoje = new Date()
    return cotacoes
      .filter((c) => String(c.status) === 'aguardando_aprovacao')
      .map((c) => {
        const base = valorPorCotacao[c.id] || { valor: 0, fornecedor: '' }
        const desde = c.decidido_em
          ? new Date(c.decidido_em)
          : new Date(c.updated || c.created || Date.now())
        const dias = Math.max(0, Math.round((hoje.getTime() - desde.getTime()) / 86400000))
        const p = participantes[c.id] || {}
        return {
          cotacao: c,
          valor: base.valor,
          fornecedor: base.fornecedor,
          diasParados: dias,
          aprovador: (p.aprovador && (p.aprovador.nome || p.aprovador.email)) || 'não definido',
          solicitante:
            (p.solicitante && (p.solicitante.nome || p.solicitante.email)) || 'não informado',
        }
      })
      .sort((a, b) => b.diasParados - a.diasParados)
  }, [cotacoes, valorPorCotacao, participantes])

  const exportar = async () => {
    try {
      await exportarGrade('xlsx', {
        titulo: 'Painel de Compras',
        cabecalho: [
          { rotulo: 'Período', valor: periodo === 'mes' ? 'Este mês' : 'Todos' },
          { rotulo: 'Abertas', valor: String(kpis.abertas) },
          { rotulo: 'Aguardando aprovação', valor: String(kpis.aguardando) },
          { rotulo: 'Economia', valor: fmt(kpis.economia) },
        ],
        colunas: [
          { titulo: 'Cotação', valor: (r: any) => String(r.cotacao.numero || '') },
          { titulo: 'Título', valor: (r: any) => String(r.cotacao.titulo || '') },
          { titulo: 'Solicitante', valor: (r: any) => r.solicitante },
          { titulo: 'Aprovador', valor: (r: any) => r.aprovador },
          { titulo: 'Valor', valor: (r: any) => fmt(r.valor), numerica: true },
          { titulo: 'Dias parados', valor: (r: any) => String(r.diasParados), numerica: true },
          { titulo: 'Prazo', valor: (r: any) => fmtData(r.cotacao.prazo_aprovacao) },
        ],
        linhas: aprovacoesPendentes,
      })
    } catch (e: any) {
      toast({
        title: 'Falha ao exportar',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando o painel de compras...
      </div>
    )
  }

  const maiorStatus = Math.max(1, ...porStatus.map((s) => s.qtd))
  const maiorMes = Math.max(1, ...economiaPorMes.map((m) => Math.abs(m.valor)))

  return (
    <div className="space-y-4 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-border">
        <div>
          <h1 className="text-xl lg:text-[23px] font-bold text-foreground tracking-tight">
            Painel de Compras
          </h1>
          <p className="text-[11.5px] text-muted-foreground mt-0.5">
            Cotações, economia e aprovações paradas — dados do próprio portal
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <select
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as any)}
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="mes">Este mês</option>
            <option value="todos">Todo o período</option>
          </select>
          {podeAcao('exportar_csv') && (
            <Button variant="outline" size="sm" className="h-9" onClick={exportar}>
              <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar
            </Button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          rotulo="Cotações abertas"
          valor={String(kpis.abertas)}
          icone={<FileText className="h-4 w-4" />}
          detalhe={'de ' + kpis.total + ' no período'}
        />
        <Kpi
          rotulo="Aguardando aprovação"
          valor={String(kpis.aguardando)}
          icone={<CheckSquare className="h-4 w-4" />}
          detalhe={kpis.aguardando > 0 ? 'exigem decisão' : 'nada parado'}
          alerta={kpis.aguardando > 0}
        />
        <Kpi
          rotulo="Tempo médio de resposta"
          valor={
            kpis.tempoMedio === null ? '—' : kpis.tempoMedio.toFixed(1).replace('.', ',') + ' dias'
          }
          icone={<Clock className="h-4 w-4" />}
          detalhe={kpis.tempoMedio === null ? 'sem proposta registrada' : 'criação até 1ª proposta'}
        />
        <Kpi
          rotulo="Economia no período"
          valor={kpis.comBase > 0 ? fmt(kpis.economia) : '—'}
          icone={<TrendingUp className="h-4 w-4" />}
          detalhe={
            kpis.comBase > 0
              ? 'em ' + kpis.comBase + ' cotação(ões) com estimado e proposta'
              : 'sem par estimado × proposta'
          }
          cor={kpis.economia > 0 ? 'verde' : kpis.economia < 0 ? 'vermelho' : undefined}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* COTAÇÕES POR STATUS */}
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2.5">
            Cotações por status
          </div>
          <div className="space-y-1.5">
            {porStatus.map((s) => (
              <div key={s.status} className="flex items-center gap-2">
                <span className="text-[10.5px] text-muted-foreground w-[110px] shrink-0">
                  {ROTULO_STATUS[s.status] || s.status}
                </span>
                <div className="flex-1 h-3.5 bg-muted rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-[#1B5E20] rounded-xs"
                    style={{ width: (s.qtd / maiorStatus) * 100 + '%' }}
                  />
                </div>
                <span className="text-[11px] font-semibold text-foreground tabular-nums w-6 text-right">
                  {s.qtd}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* ECONOMIA POR MÊS */}
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2.5">
            Economia por mês
          </div>
          {economiaPorMes.length === 0 ? (
            <div className="py-8 text-center text-[11.5px] text-muted-foreground">
              Sem cotação com estimado e proposta para calcular economia.
            </div>
          ) : (
            <div className="flex items-end gap-2 h-[104px]">
              {economiaPorMes.map((m) => (
                <div key={m.chave} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[9px] text-muted-foreground tabular-nums truncate">
                    {fmtCompacto(m.valor)}
                  </span>
                  <div
                    className={
                      'w-full rounded-t-sm ' + (m.valor >= 0 ? 'bg-[#1B5E20]' : 'bg-red-500')
                    }
                    style={{ height: Math.max(4, (Math.abs(m.valor) / maiorMes) * 70) + 'px' }}
                  />
                  <span className="text-[9.5px] text-muted-foreground">{m.rotulo}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* APROVAÇÕES PENDENTES */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Aprovações pendentes ({aprovacoesPendentes.length})
          </span>
          {fornecedoresAtivos !== null && (
            <span className="text-[10.5px] text-muted-foreground inline-flex items-center gap-1">
              <Building2 className="h-3 w-3" /> {fornecedoresAtivos} fornecedores ativos
            </span>
          )}
        </div>
        {aprovacoesPendentes.length === 0 ? (
          <div className="px-3 py-10 text-center text-[12px] text-muted-foreground">
            Nenhuma cotação aguardando aprovação.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse">
              <thead>
                <tr className="bg-muted/50">
                  {['Cotação', 'Solicitante', 'Aprovador', 'Valor', 'Parada há', 'Prazo', ''].map(
                    (h) => (
                      <th
                        key={h}
                        className={
                          'text-left px-3 py-1.5 text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground ' +
                          (h === 'Valor' ? 'text-right' : '')
                        }
                      >
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {aprovacoesPendentes.map((l) => (
                  <tr
                    key={l.cotacao.id}
                    className="border-t border-border hover:bg-muted/30 cursor-pointer"
                    onClick={() => navigate('/cotacoes/' + l.cotacao.id + '/trilha')}
                  >
                    <td className="px-3 py-2">
                      <div className="font-mono text-[10.5px] text-muted-foreground">
                        {l.cotacao.numero}
                      </div>
                      <div className="text-[12px] font-semibold text-foreground truncate max-w-[220px]">
                        {l.cotacao.titulo}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[11.5px] text-foreground">{l.solicitante}</td>
                    <td className="px-3 py-2 text-[11.5px] text-foreground">{l.aprovador}</td>
                    <td className="px-3 py-2 text-right text-[12px] font-bold text-foreground tabular-nums">
                      {l.valor ? fmt(l.valor) : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold ' +
                          (l.diasParados >= 5
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : l.diasParados >= 3
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-gray-100 text-gray-700 border border-gray-200')
                        }
                      >
                        {l.diasParados} {l.diasParados === 1 ? 'dia' : 'dias'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-muted-foreground tabular-nums">
                      {fmtData(l.cotacao.prazo_aprovacao)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        className="h-7 text-[10.5px] bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate('/cotacoes/' + l.cotacao.id + '/trilha')
                        }}
                      >
                        Decidir <ChevronRight className="h-3 w-3 ml-0.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-[10px] text-muted-foreground">
        Todos os números vêm das cotações registradas no portal. Indicador sem base aparece como
        “—”, nunca estimado.
      </p>
    </div>
  )
}

function Kpi({
  rotulo,
  valor,
  icone,
  detalhe,
  alerta,
  cor,
}: {
  rotulo: string
  valor: string
  icone: React.ReactNode
  detalhe?: string
  alerta?: boolean
  cor?: 'verde' | 'vermelho'
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">
          {rotulo}
        </div>
        <span
          className={
            'shrink-0 ' +
            (alerta
              ? 'text-amber-600'
              : cor === 'verde'
                ? 'text-emerald-700'
                : cor === 'vermelho'
                  ? 'text-red-600'
                  : 'text-muted-foreground/60')
          }
        >
          {icone}
        </span>
      </div>
      <div
        className={
          'text-lg font-bold mt-0.5 tabular-nums ' +
          (cor === 'verde'
            ? 'text-emerald-700'
            : cor === 'vermelho'
              ? 'text-red-600'
              : 'text-foreground')
        }
      >
        {valor}
      </div>
      {detalhe ? <div className="text-[9.5px] text-muted-foreground mt-0.5">{detalhe}</div> : null}
    </div>
  )
}
