import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import { exportarGrade } from '@/lib/exportar-grade'
import {
  ROTULO_STATUS,
  corStatus,
  carregarCotacao,
  montarComparativo,
  calcularEconomia,
  selecionarPropostaVencedora,
  reenviarConvite,
} from '@/services/cotacoes-service'
import {
  ArrowLeft,
  Loader2,
  Check,
  Trophy,
  Download,
  Info,
  Send,
  AlertTriangle,
  FileText,
} from 'lucide-react'

// ============================================================================
// COMPARATIVO DE PROPOSTAS — Fase 3
// ============================================================================
//
// Matriz item × fornecedor. DECISÃO CENTRAL (mockup 06 e documento de
// arquitetura): o menor preço é POR ITEM, nunca por total. Um fornecedor pode
// ser o mais barato no total e caro em dois itens — e é justamente isso que a
// compra precisa enxergar.
//
// O TOTAL de cada coluna é RECALCULADO dos itens da proposta. `valor_total`
// gravado aparece só quando diverge, como aviso: o número da tela não pode
// divergir da soma.
//
// A comparação usa o valor UNITÁRIO; quando a quantidade ofertada difere da
// solicitada a célula é marcada, porque o total deixa de ser comparável.
//
// O QUE NÃO FAZ (é Fase 4): aprovar, reprovar ou solicitar alteração. Aqui só
// se escolhe a vencedora e se reenvia convite.
// ============================================================================

const ROTULO_PROPOSTA: Record<string, string> = {
  recebida: 'Recebida',
  em_analise: 'Em análise',
  selecionada: 'Selecionada',
  reprovada: 'Reprovada',
  devolvida: 'Devolvida',
  sem_proposta: 'Sem proposta',
}

function corProposta(s: string): string {
  if (s === 'selecionada') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (s === 'em_analise') return 'bg-blue-50 text-blue-700 border-blue-200'
  if (s === 'reprovada') return 'bg-red-50 text-red-700 border-red-200'
  if (s === 'devolvida') return 'bg-amber-50 text-amber-700 border-amber-200'
  return 'bg-gray-100 text-gray-700 border-gray-200'
}

export default function CotacaoComparativoPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const [cotacao, setCotacao] = useState<any>(null)
  const [itens, setItens] = useState<any[]>([])
  const [convidados, setConvidados] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [itensProposta, setItensProposta] = useState<any[]>([])

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)

      let conv: any[] = []
      try {
        conv = (await pb.collection('cotacoes_fornecedores').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          expand: 'parceiro_id',
        })) as any[]
      } catch (_c) {
        conv = []
      }
      setConvidados(conv)

      let props: any[] = []
      try {
        props = (await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          sort: '-versao,-created',
          expand: 'parceiro_id',
        })) as any[]
      } catch (_p) {
        props = []
      }
      setPropostas(props)

      // itens de TODAS as propostas desta cotação, numa consulta só
      let ips: any[] = []
      if (props.length > 0) {
        const filtro = props.map((p) => 'proposta_id = "' + String(p.id) + '"').join(' || ')
        try {
          ips = (await pb.collection('cotacoes_propostas_itens').getFullList({
            filter: filtro,
          })) as any[]
        } catch (_i) {
          ips = []
        }
      }
      setItensProposta(ips)
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 240))
    } finally {
      setCarregando(false)
    }
  }, [id])

  useEffect(() => {
    carregar()
  }, [carregar])

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    const s = String(v).slice(0, 10)
    const [a, m, d] = s.split('-')
    if (!a || !m || !d) return '—'
    return d + '/' + m + '/' + a
  }

  // ESTIMADO: soma dos itens é a fonte da verdade. O cabeçalho só vale quando
  // nenhum item tem valor estimado (cotação antiga ou digitada sem preço).
  const estimadoCabecalho = Number(cotacao?.valor_estimado) || 0

  const comparativo = useMemo(
    () => montarComparativo(itens, propostas, itensProposta, convidados),
    [itens, propostas, itensProposta, convidados],
  )

  const estimado = comparativo.estimadoPorItem ? comparativo.estimadoTotal : estimadoCabecalho

  const economia = useMemo(
    () => calcularEconomia(estimado, comparativo.baseEconomia),
    [estimado, comparativo.baseEconomia],
  )

  const colunasComProposta = comparativo.colunas.filter((c) => c.propostaId)
  const semProposta = comparativo.colunas.filter((c) => !c.propostaId)

  const selecionar = async (coluna: any) => {
    if (!id || !coluna.propostaId || salvando) return
    setSalvando(true)
    try {
      await selecionarPropostaVencedora(
        id,
        coluna.propostaId,
        propostas,
        'Proposta v' + coluna.versao + ' de ' + coluna.fornecedor + ' selecionada no comparativo',
      )
      toast({ title: coluna.fornecedor + ' — proposta selecionada' })
      await carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível selecionar',
        description: String(e?.response?.message || e?.message || e).slice(0, 200),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const selecionarMenorTotal = () => {
    const melhor = comparativo.melhorTotal
    if (!melhor) {
      toast({ title: 'Nenhuma proposta para selecionar', variant: 'destructive' })
      return
    }
    selecionar(melhor)
  }

  const reenviar = async (conv: any) => {
    if (!id || salvando) return
    setSalvando(true)
    try {
      const nome = conv.expand?.parceiro_id?.nome || 'Fornecedor'
      await reenviarConvite(id, conv)
      toast({ title: 'Convite reenviado para ' + nome })
      await carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível reenviar',
        description: String(e?.response?.message || e?.message || e).slice(0, 200),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const exportarPdf = async () => {
    try {
      const colunasExport = comparativo.colunas.map((c) => ({
        titulo: c.fornecedor + (c.versao ? ' v' + c.versao : ''),
        valor: (row: any) => {
          if (row.__total) return fmt(c.total)
          const cel = c.celulas[String(row.id)]
          return cel ? fmt(cel.valorTotal) : '—'
        },
        numerica: true,
      }))
      const linhas: any[] = comparativo.itens.map((it) => ({ ...it }))
      linhas.push({ id: '__total', __total: true, descricao: 'TOTAL', quantidade: '', unidade: '' })
      await exportarGrade('pdf', {
        titulo: 'Comparativo — ' + (cotacao?.numero || '') + ' ' + (cotacao?.titulo || ''),
        cabecalho: [
          { rotulo: 'Cotação', valor: String(cotacao?.numero || '') },
          { rotulo: 'Estimado', valor: fmt(estimado) },
          {
            rotulo:
              comparativo.baseEconomia && economia.economia < 0 ? 'Acima do estimado' : 'Economia',
            valor: comparativo.baseEconomia
              ? fmt(Math.abs(economia.economia)) +
                ' (' +
                Math.abs(economia.economiaPct).toFixed(1) +
                '%)'
              : '—',
          },
        ],
        colunas: [
          {
            titulo: 'Item',
            valor: (row: any) =>
              String(row.descricao || '') +
              (row.__total ? '' : ' · ' + (row.quantidade || 0) + ' ' + (row.unidade || '')),
          },
          ...colunasExport,
        ],
        linhas,
      })
    } catch (e: any) {
      toast({
        title: 'Falha ao exportar',
        description: String(e?.message || e).slice(0, 200),
        variant: 'destructive',
      })
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Montando o comparativo...
      </div>
    )
  }

  if (erro || !cotacao) {
    return (
      <div className="p-6">
        <Button variant="outline" size="sm" onClick={() => navigate('/cotacoes')}>
          <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Voltar
        </Button>
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">
          {erro || 'Cotação não encontrada.'}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-10">
      {/* ---------------- CABEÇALHO ---------------- */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-border">
        <div className="min-w-0">
          <div className="text-[11.5px] text-muted-foreground inline-flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/cotacoes')}
              className="hover:text-foreground"
            >
              Cotações
            </button>
            <span>/</span>
            <button
              type="button"
              onClick={() => navigate('/cotacoes/' + cotacao.id)}
              className="font-mono hover:text-foreground"
            >
              {cotacao.numero}
            </button>
            <span>/</span>
            <span className="text-foreground font-semibold">Comparativo</span>
          </div>
          <h1 className="text-xl lg:text-[23px] font-bold text-foreground tracking-tight mt-1">
            Comparativo de propostas
          </h1>
          <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">
            {cotacao.titulo}
          </p>{' '}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {' '}
          {podeAcao('exportar_csv') && (
            <Button variant="outline" size="sm" className="h-9" onClick={exportarPdf}>
              <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar PDF
            </Button>
          )}
          {podeAcao('editar') && (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={selecionarMenorTotal}
              disabled={salvando || !comparativo.melhorTotal}
            >
              <Trophy className="h-3.5 w-3.5 mr-1.5" /> Selecionar vencedora
            </Button>
          )}
        </div>
      </div>

      {colunasComProposta.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card py-16 text-center">
          <FileText className="h-8 w-8 mx-auto text-muted-foreground/60" />
          <p className="mt-2 text-sm font-medium text-foreground">Nenhuma proposta recebida</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            O comparativo aparece quando pelo menos um fornecedor tiver proposta registrada.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3 h-8"
            onClick={() => navigate('/cotacoes/' + cotacao.id)}
          >
            <ArrowLeft className="h-3 w-3 mr-1.5" /> Voltar para a cotação
          </Button>
        </div>
      ) : (
        <>
          {/* ---------------- MATRIZ ---------------- */}
          <div className="rounded-xl border border-border bg-card overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr className="bg-muted/60">
                  <th className="text-left px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground border-b border-border w-[34%]">
                    Item
                  </th>
                  {comparativo.colunas.map((c) => (
                    <th
                      key={c.parceiroId || c.propostaId}
                      className="px-3 py-2 border-b border-border align-top text-left"
                    >
                      <div
                        className="text-[11.5px] font-bold text-foreground truncate max-w-[190px]"
                        title={c.fornecedor}
                      >
                        {c.fornecedor}
                        {c.versao ? (
                          <span className="font-mono font-normal text-muted-foreground text-[10px] ml-1">
                            v{c.versao}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-center gap-1 flex-wrap">
                        <span
                          className={
                            'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ' +
                            corProposta(c.status)
                          }
                        >
                          {ROTULO_PROPOSTA[c.status] || c.status}
                        </span>
                        {c.propostaId && podeAcao('editar') ? (
                          <button
                            type="button"
                            onClick={() => selecionar(c)}
                            disabled={salvando || c.status === 'selecionada'}
                            className={
                              'text-[9.5px] font-semibold px-1.5 py-0.5 rounded border ' +
                              (c.status === 'selecionada'
                                ? 'border-emerald-200 text-emerald-700 bg-emerald-50 cursor-default'
                                : 'border-border text-muted-foreground hover:text-foreground hover:border-foreground/30')
                            }
                          >
                            {c.status === 'selecionada' ? 'Vencedora' : 'Selecionar'}
                          </button>
                        ) : null}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparativo.itens.map((it, idx) => (
                  <tr key={it.id} className={idx % 2 === 1 ? 'bg-muted/20' : ''}>
                    <td className="px-3 py-2 border-b border-border align-top">
                      <div className="text-[12px] font-medium text-foreground leading-snug">
                        {it.descricao}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {Number(it.quantidade) || 0} {it.unidade || ''}
                        {it.valor_estimado_unitario > 0
                          ? ' · estimado ' + fmt(it.valor_estimado_unitario) + '/un'
                          : ''}
                      </div>
                      {it.especificacao ? (
                        <div className="text-[10px] text-muted-foreground truncate">
                          {it.especificacao}
                        </div>
                      ) : null}
                    </td>
                    {comparativo.colunas.map((c) => {
                      const cel = c.celulas[String(it.id)]
                      return (
                        <td
                          key={(c.parceiroId || c.propostaId) + String(it.id)}
                          className="px-3 py-2 border-b border-border align-middle"
                        >
                          {!cel ? (
                            <span className="text-[12px] text-muted-foreground/70">—</span>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              {cel.menor && (
                                <span className="inline-flex items-center rounded bg-blue-600 text-white text-[8.5px] font-bold px-1 py-0.5 uppercase tracking-wide shrink-0">
                                  menor
                                </span>
                              )}
                              <div className="text-right">
                                <div
                                  className={
                                    'text-[12px] tabular-nums font-semibold ' +
                                    (cel.menor ? 'text-emerald-700' : 'text-foreground')
                                  }
                                >
                                  {fmt(cel.valorTotal)}
                                </div>
                                <div className="text-[9.5px] text-muted-foreground tabular-nums">
                                  {fmt(cel.valorUnitario)}/un
                                  {cel.quantidadeDivergente ? ' · qtd div.' : ''}
                                </div>
                              </div>
                              {cel.menor ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              ) : null}
                            </div>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}

                {/* TOTAL — recalcular dos itens é o que garante que não diverge */}
                <tr className="bg-muted/40">
                  <td className="px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-foreground">
                    Total
                  </td>
                  {comparativo.colunas.map((c) => (
                    <td
                      key={'total-' + (c.parceiroId || c.propostaId)}
                      className="px-3 py-2 text-right"
                    >
                      {c.propostaId ? (
                        <>
                          <div className="text-[13px] font-bold text-foreground tabular-nums">
                            {fmt(c.total)}
                          </div>
                          <div className="text-[9.5px] text-muted-foreground">
                            {c.itensVencidos} de {comparativo.itens.length} itens no menor preço
                          </div>
                          {Math.abs(c.total - c.totalDeclarado) > 0.01 && (
                            <div
                              className="text-[9.5px] text-amber-600 inline-flex items-center gap-0.5"
                              title="O total gravado na proposta difere da soma dos itens"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" /> declarado{' '}
                              {fmt(c.totalDeclarado)}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-[12px] text-muted-foreground/70">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          {/* ---------------- RESUMO ---------------- */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-3">
            <div className="rounded-xl border border-border bg-card p-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
                Resumo
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Estimado
                  </div>
                  <div className="text-[13px] font-semibold text-foreground tabular-nums">
                    {estimado > 0 ? fmt(estimado) : '—'}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">
                    {comparativo.estimadoPorItem ? 'soma dos itens' : 'valor do cabeçalho'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {comparativo.baseEconomia && economia.economia < 0
                      ? 'Acima do estimado'
                      : 'Economia'}
                  </div>
                  <div
                    className={
                      'text-[13px] font-bold tabular-nums ' +
                      (comparativo.baseEconomia
                        ? economia.economia >= 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                        : 'text-foreground')
                    }
                  >
                    {comparativo.baseEconomia && estimado > 0
                      ? fmt(Math.abs(economia.economia))
                      : '—'}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">
                    {comparativo.baseEconomia && estimado > 0
                      ? Math.abs(economia.economiaPct).toFixed(1) + '%'
                      : 'sem base'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Propostas
                  </div>
                  <div className="text-[13px] font-semibold text-foreground tabular-nums">
                    {colunasComProposta.length} de {comparativo.colunas.length}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">convidados</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Menor total
                  </div>
                  <div className="text-[13px] font-semibold text-foreground tabular-nums">
                    {comparativo.melhorTotal ? fmt(comparativo.melhorTotal.total) : '—'}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground truncate">
                    {comparativo.melhorTotal ? comparativo.melhorTotal.fornecedor : 'sem proposta'}
                  </div>
                </div>
              </div>
              {comparativo.baseEconomia ? (
                <p className="mt-2 pt-2 border-t border-border text-[10px] text-muted-foreground">
                  Economia calculada sobre{' '}
                  <strong className="text-foreground">{comparativo.baseEconomia.fornecedor}</strong>
                  {comparativo.selecionada
                    ? ' (selecionada)'
                    : ' (menor total, ainda não selecionada)'}
                  .
                </p>
              ) : null}
            </div>

            <div className="rounded-xl border border-border bg-card p-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
                Situação dos convites
              </div>
              <div className="space-y-1.5">
                {comparativo.colunas.map((c) => (
                  <div
                    key={'sit-' + (c.parceiroId || c.propostaId)}
                    className="flex items-center justify-between gap-2"
                  >
                    <span
                      className="text-[11px] text-foreground truncate max-w-[150px]"
                      title={c.fornecedor}
                    >
                      {c.fornecedor}
                    </span>
                    <span className="text-[10.5px] text-muted-foreground shrink-0">
                      {c.propostaId
                        ? 'v' + c.versao + ' · ' + (ROTULO_PROPOSTA[c.status] || c.status)
                        : 'sem resposta'}
                    </span>
                  </div>
                ))}
                {comparativo.colunas.length === 0 && (
                  <div className="text-[11px] text-muted-foreground">Nenhum convite enviado.</div>
                )}
              </div>
              <div className="mt-2 pt-2 border-t border-border text-[10px] text-muted-foreground">
                Cotação:{' '}
                <span
                  className={
                    corStatus(String(cotacao.status)) + ' rounded-full border px-1.5 py-0.5'
                  }
                >
                  {ROTULO_STATUS[String(cotacao.status)] || cotacao.status}
                </span>
              </div>
            </div>
          </div>

          {/* ---------------- QUEM NÃO RESPONDEU ---------------- */}
          {semProposta.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-start gap-2">
              <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-[11.5px] text-amber-900 min-w-0 flex-1">
                <div className="font-semibold">
                  {semProposta.length === 1
                    ? semProposta[0].fornecedor + ' não respondeu ao convite.'
                    : semProposta.length + ' fornecedores não responderam ao convite.'}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {semProposta.map((c) => {
                    const conv = convidados.filter((x) => String(x.parceiro_id) === c.parceiroId)[0]
                    return (
                      <span
                        key={'np-' + c.parceiroId}
                        className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-white/70 px-1.5 py-0.5"
                      >
                        <span className="text-[10.5px]">{c.fornecedor}</span>
                        {conv?.enviado_em ? (
                          <span className="text-[9.5px] text-amber-700">
                            enviado {fmtData(conv.enviado_em)}
                          </span>
                        ) : null}
                        {conv && podeAcao('convidar') ? (
                          <button
                            type="button"
                            onClick={() => reenviar(conv)}
                            disabled={salvando}
                            className="text-[10px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            <Send className="h-2.5 w-2.5" /> Reenviar
                          </button>
                        ) : null}
                      </span>
                    )
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
