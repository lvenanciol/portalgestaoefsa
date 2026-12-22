import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import {
  ROTULO_STATUS,
  carregarCotacao,
  selecionarPropostaVencedora,
  type StatusCotacao,
} from '@/services/cotacoes-service'
import { ArrowLeft, Loader2, Check, FileText, AlertTriangle, Trophy } from 'lucide-react'
import { corStatus } from '@/services/cotacoes-service'

// ============================================================================
// COMPARATIVO DE PROPOSTAS — Fase 4
// ============================================================================
//
// REGRA CENTRAL: o menor preço é POR ITEM, nunca por total. Comparar totais
// esconde o fornecedor que é barato num item e caro em outro.
//
// O TOTAL de cada coluna é RECALCULADO dos itens da proposta; o valor gravado
// só aparece como conferência, quando difere.
//
// A comparação é feita AQUI, sobre itens da cotação × itens das propostas —
// nunca sobre o `valor_total` digitado no formulário.
//
// APROVAÇÃO PARCIAL (pendência 3, 22/12/2026): cada item traz a sua decisão
// (`aprovado` / `recusado` / pendente) e o motivo. O cabeçalho mostra os
// totais separados, porque "estimado" sozinho mistura item que ninguém vai
// comprar com item que vai.
// ============================================================================

interface Coluna {
  propostaId: string
  parceiroId: string
  nome: string
  total: number
  gravado: number
  porItem: Record<string, { valor_unitario: number; quantidade_ofertada: number }>
}

export default function CotacaoComparativoPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cotacao, setCotacao] = useState<any>(null)
  const [itens, setItens] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [itensProposta, setItensProposta] = useState<any[]>([])
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)
      try {
        const props = await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          sort: '-versao,-created',
          expand: 'parceiro_id',
        })
        setPropostas(props as any[])
        const its = await pb.collection('cotacoes_propostas_itens').getFullList({
          filter: props.map((p: any) => 'proposta_id = "' + p.id + '"').join(' || ') || 'id = ""',
        })
        setItensProposta(its as any[])
      } catch (_p) {
        setPropostas([])
        setItensProposta([])
      }
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setCarregando(false)
    }
  }, [id])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /** só a ÚLTIMA versão de cada fornecedor entra na comparação */
  const ultimas = useMemo(() => {
    const porParceiro: Record<string, any> = {}
    for (const p of propostas) {
      const k = String(p.parceiro_id || '')
      const v = Number(p.versao) || 1
      if (!porParceiro[k] || v > (Number(porParceiro[k].versao) || 1)) porParceiro[k] = p
    }
    return Object.keys(porParceiro).map((k) => porParceiro[k])
  }, [propostas])

  /** colunas: fornecedor + total recalculado dos itens */
  const colunas = useMemo<Coluna[]>(() => {
    return ultimas.map((p: any) => {
      const meus = itensProposta.filter((ip) => String(ip.proposta_id) === String(p.id))
      const porItem: Record<string, any> = {}
      let soma = 0
      for (const ip of meus) {
        const q = Number(ip.quantidade_ofertada) || 0
        const v = Number(ip.valor_unitario) || 0
        /**
         * NOME DO CAMPO CORRETO — 22/12/2026 (pendência 1).
         * ==================================================
         * Era `ip.item_cotacao_id`, que NÃO EXISTE: a coleção
         * `cotacoes_propostas_itens` guarda `cotacao_item_id` (confirmado na
         * migration 088_cotacoes_fundacao). O mapa saía com a chave
         * `undefined` para todas as linhas e a coluna do fornecedor vinha
         * vazia em TODA linha — o comparativo parecia não ter dados.
         */
        const iid = String(ip.cotacao_item_id || '')
        porItem[iid] = {
          valor_unitario: v,
          quantidade_ofertada: q,
        }
        soma += q * v
      }
      return {
        propostaId: String(p.id),
        parceiroId: String(p.parceiro_id || ''),
        nome: p.expand?.parceiro_id?.nome || 'Fornecedor',
        total: Math.round(soma * 100) / 100,
        gravado: Number(p.valor_total) || 0,
        porItem: porItem,
      }
    })
  }, [ultimas, itensProposta])

  /** linhas: um item da cotação × valor unitário de cada fornecedor */
  const linhas = useMemo(() => {
    return itens.map((it) => {
      const celulas = colunas.map((c) => {
        const ip = c.porItem[String(it.id)]
        return {
          parceiroId: c.parceiroId,
          valorUnitario: ip ? Number(ip.valor_unitario) || 0 : 0,
          quantidadeDiferente: ip
            ? Number(ip.quantidade_ofertada) > 0 &&
              Number(ip.quantidade_ofertada) !== Number(it.quantidade)
            : false,
        }
      })
      const validos = celulas.filter((c) => c.valorUnitario > 0)
      const menor =
        validos.length > 1
          ? Math.min.apply(
              null,
              validos.map((c) => c.valorUnitario),
            )
          : 0
      /**
       * DECISÃO DO ITEM VAI PARA O COMPARATIVO — pendência 3, 22/12/2026.
       * ==================================================================
       * Com a aprovação parcial, o comparativo precisa dizer quais itens
       * foram aprovados e quais foram recusados: sem isso o "menor total"
       * mistura item que ninguém vai comprar com item que vai, e a economia
       * calculada mente.
       */
      const decisao = String(it.aprovacao_item || 'pendente')
      return {
        itemId: String(it.id),
        descricao: it.descricao,
        quantidade: it.quantidade,
        unidade: it.unidade,
        aprovacao: decisao,
        motivo: String(it.motivo_item || ''),
        valorEstimado: (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0),
        celulas: celulas.map((c) => ({
          ...c,
          menor: menor > 0 && c.valorUnitario === menor,
        })),
      }
    })
  }, [itens, colunas])

  const totalEstimado = useMemo(
    () => linhas.reduce((s, l) => s + (l.valorEstimado || 0), 0),
    [linhas],
  )
  /** totais separados por decisão do item — pendência 3, 22/12/2026 */
  const totaisPorDecisao = useMemo(() => {
    let aprovado = 0
    let recusado = 0
    let pendente = 0
    for (const l of linhas) {
      const v = l.valorEstimado || 0
      if (l.aprovacao === 'aprovado') aprovado += v
      else if (l.aprovacao === 'reprovado') recusado += v
      else pendente += v
    }
    return {
      aprovado: Math.round(aprovado * 100) / 100,
      recusado: Math.round(recusado * 100) / 100,
      pendente: Math.round(pendente * 100) / 100,
    }
  }, [linhas])

  const melhor = useMemo(() => {
    if (!colunas.length) return null
    return colunas.reduce((a, b) => (b.total > 0 && b.total < a.total ? b : a), colunas[0])
  }, [colunas])
  const economia = melhor && totalEstimado > 0 ? totalEstimado - melhor.total : 0

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const escolher = async () => {
    if (!melhor || salvando) return
    setSalvando(true)
    try {
      await selecionarPropostaVencedora(
        String(id),
        melhor.propostaId,
        ultimas,
        'Menor total recalculado dos itens',
      )
      toast({
        title: 'Proposta escolhida',
        description: melhor.nome + ' · ' + fmt(melhor.total),
      })
      void carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível escolher',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando comparativo...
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
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-start gap-2 min-w-0">
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            onClick={() => navigate('/cotacoes/' + String(id))}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-foreground tracking-tight truncate">
              <span className="font-mono text-muted-foreground font-normal text-[15px] mr-2">
                {cotacao.numero}
              </span>
              Comparativo de propostas
            </h1>
            <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">{cotacao.titulo}</p>
          </div>
        </div>
        {melhor && podeAcao('editar') ? (
          <Button
            size="sm"
            className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white shrink-0"
            onClick={() => void escolher()}
            disabled={salvando}
          >
            {salvando ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Trophy className="h-3.5 w-3.5 mr-1.5" />
            )}
            Escolher {melhor.nome}
          </Button>
        ) : null}
      </div>

      {colunas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card py-16 text-center">
          <FileText className="h-8 w-8 mx-auto text-muted-foreground/60" />
          <p className="mt-2 text-sm font-medium text-foreground">Nenhuma proposta recebida</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Convide fornecedores e registre as propostas para comparar.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ' +
                corStatus(String(cotacao.status || ''))
              }
            >
              {ROTULO_STATUS[String(cotacao.status)] || cotacao.status}
            </span>
            <span className="text-[11.5px] text-muted-foreground">
              Estimado: <strong className="text-foreground">{fmt(totalEstimado)}</strong>
            </span>
            {/* TOTAIS POR DECISÃO — pendência 3, 22/12/2026.
                Com aprovação parcial, "estimado" sozinho engana: mostra
                quanto do valor está aprovado, recusado e ainda pendente. */}
            {totaisPorDecisao.aprovado > 0 || totaisPorDecisao.recusado > 0 ? (
              <>
                {totaisPorDecisao.aprovado > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                    aprovado {fmt(totaisPorDecisao.aprovado)}
                  </span>
                ) : null}
                {totaisPorDecisao.recusado > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                    recusado {fmt(totaisPorDecisao.recusado)}
                  </span>
                ) : null}
                {totaisPorDecisao.pendente > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    pendente {fmt(totaisPorDecisao.pendente)}
                  </span>
                ) : null}
              </>
            ) : null}
            {melhor ? (
              <span className="text-[11.5px] text-muted-foreground">
                Melhor total: <strong className="text-foreground">{fmt(melhor.total)}</strong>
                {' · '}
                {economia < 0 ? 'Acima do estimado' : 'Economia'}:{' '}
                <strong className={economia >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                  {fmt(Math.abs(economia))}
                  {totalEstimado > 0
                    ? ' (' + ((Math.abs(economia) / totalEstimado) * 100).toFixed(1) + '%)'
                    : ''}
                </strong>
              </span>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-card overflow-x-auto">
            <table className="w-full border-collapse text-[12px] min-w-[720px]">
              <thead>
                <tr className="bg-muted text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-3 py-2 text-right">Estimado</th>
                  {colunas.map((c) => (
                    <th key={c.propostaId} className="px-3 py-2 text-right">
                      <div className="truncate max-w-[140px]" title={c.nome}>
                        {c.nome}
                      </div>
                      <div className="text-[9.5px] font-normal normal-case text-muted-foreground">
                        {fmt(c.total)}
                        {c.gravado > 0 && Math.abs(c.gravado - c.total) >= 0.01 ? (
                          <span className="inline-flex items-center gap-0.5 ml-1 text-amber-600">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {fmt(c.gravado)}
                          </span>
                        ) : null}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.itemId} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{l.descricao}</span>
                        {/* selo da decisão do item — pendência 3, 22/12/2026 */}
                        {l.aprovacao === 'aprovado' ? (
                          <span className="shrink-0 rounded-full border border-emerald-300 bg-emerald-50 px-1 py-0.5 text-[8.5px] font-semibold text-emerald-800">
                            aprovado
                          </span>
                        ) : l.aprovacao === 'reprovado' ? (
                          <span
                            className="shrink-0 rounded-full border border-red-300 bg-red-50 px-1 py-0.5 text-[8.5px] font-semibold text-red-700"
                            title={l.motivo || undefined}
                          >
                            recusado
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {l.quantidade} {l.unidade || ''}
                      </div>
                      {l.aprovacao === 'reprovado' && l.motivo ? (
                        <div className="text-[9px] text-red-600 mt-0.5" title={l.motivo}>
                          {String(l.motivo).slice(0, 80)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                      {l.valorEstimado ? fmt(l.valorEstimado) : '—'}
                    </td>
                    {l.celulas.map((cel) => (
                      <td
                        key={cel.parceiroId}
                        className={
                          'px-3 py-1.5 text-right tabular-nums ' +
                          (cel.menor ? 'text-emerald-700 font-bold' : 'text-foreground')
                        }
                      >
                        {cel.valorUnitario ? (
                          <span className="inline-flex items-center gap-1">
                            {cel.menor ? <Check className="h-3 w-3" /> : null}
                            {fmt(cel.valorUnitario)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                        {cel.quantidadeDiferente ? (
                          <AlertTriangle className="h-3 w-3 text-amber-500 inline ml-1" />
                        ) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/50 font-semibold">
                  <td className="px-3 py-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                    Total
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {totalEstimado ? fmt(totalEstimado) : '—'}
                  </td>
                  {colunas.map((c) => (
                    <td key={c.propostaId} className="px-3 py-2 text-right tabular-nums">
                      {c.total ? fmt(c.total) : '—'}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
