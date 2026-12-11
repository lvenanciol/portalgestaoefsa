import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import {
  ROTULO_STATUS,
  corStatus,
  carregarCotacao,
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
// REGRA CENTRAL: o menor preço é POR ITEM, nunca por total. Comparar totais
// esconde o item em que um fornecedor é caro e outro barato — é justamente a
// informação que decide a compra.
//
// O TOTAL de cada coluna é RECALCULADO dos itens da proposta; o valor gravado
// aparece ao lado quando diverge, para o número da tela não mentir.
//
// 11/12/2026: o cabeçalho mostra solicitante e TODOS os aprovadores (a cotação
// pode ter mais de um e qualquer um deles decide).
//
// A comparação é feita AQUI, sobre itens da cotação × itens das propostas —
// sem depender de função de serviço com assinatura diferente.
// ============================================================================

const ROTULO_CONVITE: Record<string, string> = {
  convidado: 'convidado',
  enviado: 'enviado',
  recusou: 'recusou',
  respondido: 'respondido',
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
      try {
        const conv = await pb.collection('cotacoes_fornecedores').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          expand: 'parceiro_id',
        })
        setConvidados(conv as any[])
      } catch (_c) {
        setConvidados([])
      }
      try {
        const props = await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          sort: '-versao,-created',
          expand: 'parceiro_id',
        })
        setPropostas(props as any[])
        const ids = (props as any[]).map((p) => String(p.id))
        if (ids.length) {
          const its = await pb.collection('cotacoes_propostas_itens').getFullList({
            filter: ids.map((x) => 'proposta_id = "' + x + '"').join(' || '),
          })
          setItensProposta(its as any[])
        } else setItensProposta([])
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
    carregar()
  }, [carregar])

  /** última versão por fornecedor — é o que conta na comparação */
  const ultimas = useMemo(() => {
    const mapa: Record<string, any> = {}
    for (const p of propostas) {
      const pid = String(p.parceiro_id || '')
      if (!pid) continue
      if (!mapa[pid] || Number(p.versao) > Number(mapa[pid].versao)) mapa[pid] = p
    }
    return Object.keys(mapa).map((k) => mapa[k])
  }, [propostas])

  /** colunas: fornecedor + total recalculado dos itens */
  const colunas = useMemo(() => {
    return ultimas.map((p) => {
      const meus = itensProposta.filter((ip) => String(ip.proposta_id) === String(p.id))
      let soma = 0
      const porItem: Record<string, any> = {}
      for (const ip of meus) {
        const iid = String(ip.cotacao_item_id || '')
        porItem[iid] = ip
        const qtd = Number(ip.quantidade_ofertada) || 0
        const vu = Number(ip.valor_unitario) || 0
        soma += qtd ? qtd * vu : vu
      }
      return {
        propostaId: String(p.id),
        parceiroId: String(p.parceiro_id || ''),
        nome: p.expand?.parceiro_id?.nome || 'Fornecedor',
        versao: Number(p.versao) || 1,
        status: String(p.status || ''),
        total: Math.round(soma * 100) / 100,
        gravado: Number(p.valor_total) || 0,
        porItem,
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
      return {
        itemId: String(it.id),
        descricao: it.descricao,
        quantidade: it.quantidade,
        unidade: it.unidade,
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
  const melhor = useMemo(() => {
    if (!colunas.length) return null
    return colunas.reduce((a, b) => (b.total > 0 && b.total < a.total ? b : a), colunas[0])
  }, [colunas])
  const economia = melhor && totalEstimado > 0 ? totalEstimado - melhor.total : 0

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const selecionarVencedora = async () => {
    if (!melhor || salvando) return
    setSalvando(true)
    try {
      // marca a escolhida e devolve as outras ao estado anterior
      for (const p of propostas) {
        const atual = String(p.status || '')
        if (String(p.id) === melhor.propostaId) {
          if (atual !== 'selecionada')
            await pb.collection('cotacoes_propostas').update(String(p.id), {
              status: 'selecionada',
            })
        } else if (atual === 'selecionada') {
          await pb.collection('cotacoes_propostas').update(String(p.id), { status: 'em_analise' })
        }
      }
      try {
        await pb.collection('cotacoes_eventos').create({
          cotacao_id: String(cotacao.id),
          tipo: 'proposta_selecionada',
          descricao:
            'Proposta de ' +
            melhor.nome +
            ' selecionada — ' +
            fmt(melhor.total) +
            ' (menor preço por item)',
          autor_id: (pb.authStore.record as any)?.id || '',
          autor_nome: (pb.authStore.record as any)?.name || '',
          origem: 'web',
        })
      } catch (_e) {
        /* falha na trilha NAO bloqueia a selecao ja gravada */
      }
      toast({ title: 'Proposta de ' + melhor.nome + ' selecionada' })
      carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível selecionar',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const reenviar = async (conv: any) => {
    try {
      await reenviarConvite(String(cotacao.id), conv)
      toast({ title: 'Convite reenviado' })
      carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível reenviar',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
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

  const nomesAprovadores = ((cotacao.expand?.aprovadores as any[]) || [])
    .map((a: any) => a?.name || a?.email)
    .filter(Boolean)

  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
        <div className="min-w-0">
          <div className="text-[11.5px] text-muted-foreground inline-flex items-center gap-1">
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
          <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">{cotacao.titulo}</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            Solicitante:{' '}
            <strong className="text-foreground">
              {cotacao.expand?.solicitante_id?.name || '—'}
            </strong>
            {' · '}Aprovador{nomesAprovadores.length > 1 ? 'es' : ''}:{' '}
            <strong className="text-foreground">
              {nomesAprovadores.length
                ? nomesAprovadores.join(', ')
                : cotacao.expand?.aprovador_id?.name || 'não definido'}
            </strong>
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {podeAcao('editar') && colunas.length > 0 ? (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={selecionarVencedora}
              disabled={salvando}
            >
              <Trophy className="h-3.5 w-3.5 mr-1.5" /> Selecionar vencedora
            </Button>
          ) : null}
        </div>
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
            <table className="w-full text-[11.5px]">
              <thead>
                <tr className="bg-muted text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="text-left px-3 py-2 font-semibold">Item</th>
                  <th className="text-right px-3 py-2 font-semibold">Estimado</th>
                  {colunas.map((c) => (
                    <th key={c.parceiroId} className="text-right px-3 py-2 font-semibold">
                      <div className="truncate max-w-[160px]" title={c.nome}>
                        {c.nome}
                      </div>
                      <div className="text-[9px] normal-case font-normal">
                        v{c.versao}
                        {c.status === 'selecionada' ? ' · selecionada' : ''}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.itemId} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <div className="font-medium text-foreground">{l.descricao}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {l.quantidade} {l.unidade || ''}
                      </div>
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
                <tr className="border-t-2 border-border bg-muted/40 font-bold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {totalEstimado ? fmt(totalEstimado) : '—'}
                  </td>
                  {colunas.map((c) => (
                    <td key={c.parceiroId} className="px-3 py-2 text-right tabular-nums">
                      {c.total ? fmt(c.total) : '—'}
                      {c.gravado > 0 && Math.abs(c.gravado - c.total) > 0.01 ? (
                        <span
                          className="block text-[9.5px] font-normal text-amber-600"
                          title="Valor gravado na proposta — a tela soma os itens."
                        >
                          gravado {fmt(c.gravado)}
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          {convidados.length > 0 ? (
            <div className="rounded-xl border border-border bg-card">
              <div className="px-3 py-2 border-b border-border">
                <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  Convidados ({convidados.length})
                </span>
              </div>
              <div className="divide-y divide-border">
                {convidados.map((c: any) => {
                  const tem = propostas.some(
                    (p: any) => String(p.parceiro_id) === String(c.parceiro_id),
                  )
                  return (
                    <div key={c.id} className="px-3 py-2 flex items-center gap-3">
                      <span className="text-[12px] font-medium text-foreground truncate flex-1">
                        {c.expand?.parceiro_id?.nome || 'Fornecedor'}
                      </span>
                      <span className="text-[10.5px] text-muted-foreground shrink-0">
                        {tem
                          ? 'proposta recebida'
                          : ROTULO_CONVITE[String(c.status_convite)] || 'convidado'}
                      </span>
                      {!tem && podeAcao('convidar') ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px] shrink-0"
                          onClick={() => reenviar(c)}
                        >
                          <Send className="h-3 w-3 mr-1" /> Reenviar
                        </Button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          <p className="text-[10.5px] text-muted-foreground inline-flex items-start gap-1">
            <Info className="h-3 w-3 mt-0.5 shrink-0" />
            O menor preço é marcado POR ITEM. O total de cada coluna é a soma dos itens da proposta;
            quando o valor gravado diverge, os dois aparecem.
          </p>
        </>
      )}
    </div>
  )
}
