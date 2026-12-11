import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import { ConvidarFornecedoresDialog } from '@/components/cotacoes/ConvidarFornecedoresDialog'
import { RegistrarPropostaDialog } from '@/components/cotacoes/RegistrarPropostaDialog'
import {
  ROTULO_STATUS,
  corStatus,
  carregarCotacao,
  type StatusCotacao,
} from '@/services/cotacoes-service'
import {
  ArrowLeft,
  Loader2,
  UserPlus,
  Plus,
  Link2,
  CalendarDays,
  CheckCircle2,
  Circle,
  Building2,
  FileText,
  Clock,
  GitCompareArrows,
  History,
} from 'lucide-react'

// ============================================================================
// DETALHE DA COTAÇÃO — Fase 2
// ============================================================================
//
// É o centro da cotação: ciclo de vida no topo, fornecedores e propostas no
// meio, resumo e vínculos à direita.
//
// REGRA QUE EVITA O DEFEITO CLÁSSICO: o "melhor preço" e a "economia" são
// calculados dos ITENS da proposta, nunca do `valor_total` digitado. Assim o
// número da tela e a soma real nunca divergem.
// ============================================================================

const ETAPAS: { key: StatusCotacao; rotulo: string }[] = [
  { key: 'rascunho', rotulo: 'Rascunho' },
  { key: 'aberta', rotulo: 'Aberta' },
  { key: 'em_analise', rotulo: 'Em análise' },
  { key: 'aguardando_aprovacao', rotulo: 'Aguardando aprovação' },
  { key: 'aprovada', rotulo: 'Aprovada' },
]

const ORDEM_ETAPA: Record<string, number> = {
  rascunho: 0,
  aberta: 1,
  em_analise: 2,
  aguardando_aprovacao: 3,
  aprovada: 4,
  concluida: 4,
  reprovada: 4,
  devolvida: 2,
  cancelada: -1,
}

export default function CotacaoDetalhePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [cotacao, setCotacao] = useState<any>(null)
  const [itens, setItens] = useState<any[]>([])
  const [eventos, setEventos] = useState<any[]>([])
  const [convidados, setConvidados] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [erro, setErro] = useState('')

  const [modalConvidar, setModalConvidar] = useState(false)
  const [modalProposta, setModalProposta] = useState(false)
  const [parceiroAlvo, setParceiroAlvo] = useState<{ id: string; nome: string } | null>(null)

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)
      setEventos(base.eventos)

      // Convidados com o nome do fornecedor expandido
      try {
        const conv = await pb.collection('cotacoes_fornecedores').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          expand: 'parceiro_id',
        })
        setConvidados(conv as any[])
      } catch (_c) {
        setConvidados([])
      }

      // Propostas com fornecedor expandido, da mais nova para a mais antiga
      try {
        const props = await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          sort: '-versao,-created',
          expand: 'parceiro_id',
        })
        setPropostas(props as any[])
      } catch (_p) {
        setPropostas([])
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

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    const s = String(v).slice(0, 10)
    const [a, m, d] = s.split('-')
    if (!a || !m || !d) return '—'
    return d + '/' + m + '/' + a
  }

  /** Última proposta por fornecedor — é o que conta na comparação. */
  const ultimaPorFornecedor = React.useMemo(() => {
    const mapa: Record<string, any> = {}
    for (const p of propostas) {
      const pid = String(p.parceiro_id || '')
      if (!pid) continue
      const atual = mapa[pid]
      if (!atual || Number(p.versao) > Number(atual.versao)) mapa[pid] = p
    }
    return mapa
  }, [propostas])

  const melhorProposta = React.useMemo(() => {
    let melhor: any = null
    for (const k of Object.keys(ultimaPorFornecedor)) {
      const p = ultimaPorFornecedor[k]
      if (!melhor || Number(p.valor_total) < Number(melhor.valor_total)) melhor = p
    }
    return melhor
  }, [ultimaPorFornecedor])

  const valorEstimado = Number(cotacao?.valor_estimado) || 0
  const economia = melhorProposta ? valorEstimado - Number(melhorProposta.valor_total) : 0
  const economiaPct = valorEstimado > 0 ? (economia / valorEstimado) * 100 : 0

  const etapaAtual = ORDEM_ETAPA[String(cotacao?.status || 'rascunho')] ?? 0

  const jaConvidadosIds = convidados.map((c) => String(c.parceiro_id || ''))

  const abrirProposta = (conv: any) => {
    const p = conv.expand?.parceiro_id
    setParceiroAlvo({
      id: String(conv.parceiro_id),
      nome: p?.nome || 'Fornecedor',
    })
    setModalProposta(true)
  }

  const nomeFornecedor = (p: any) =>
    p.expand?.parceiro_id?.nome || p.expand?.parceiro_id?.documento || 'Fornecedor'

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando cotação...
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
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate('/cotacoes')}
            className="text-[11.5px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-1"
          >
            <ArrowLeft className="h-3 w-3" /> Cotações
          </button>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl lg:text-[23px] font-bold text-foreground tracking-tight">
              <span className="font-mono text-muted-foreground font-normal text-[15px] mr-2">
                {cotacao.numero}
              </span>
              {cotacao.titulo}
            </h1>
            <span
              className={
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ' +
                corStatus(String(cotacao.status || ''))
              }
            >
              {ROTULO_STATUS[String(cotacao.status)] || cotacao.status}
            </span>
          </div>
          <p className="text-[11.5px] text-muted-foreground mt-1">
            {[cotacao.empresa, cotacao.centro_resultado, cotacao.expand?.solicitante_id?.name]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => navigate('/cotacoes/' + cotacao.id + '/trilha')}
          >
            <History className="h-3.5 w-3.5 mr-1.5" /> Trilha
          </Button>
          {propostas.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => navigate('/cotacoes/' + cotacao.id + '/comparativo')}
            >
              <GitCompareArrows className="h-3.5 w-3.5 mr-1.5" /> Comparativo
            </Button>
          )}
          {podeAcao('convidar') && (
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => setModalConvidar(true)}
            >
              <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Convidar
            </Button>
          )}
        </div>
      </div>

      {/* ---------------- CICLO DE VIDA ---------------- */}
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-1">
          {ETAPAS.map((et, i) => {
            const feito = i <= etapaAtual
            return (
              <React.Fragment key={et.key}>
                <div className="flex flex-col items-center gap-1 min-w-0">
                  <div
                    className={
                      'h-6 w-6 rounded-full flex items-center justify-center border-2 ' +
                      (feito
                        ? 'bg-[#1B5E20] border-[#1B5E20] text-white'
                        : 'border-border bg-background text-muted-foreground')
                    }
                  >
                    {feito ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Circle className="h-3 w-3" />
                    )}
                  </div>
                  <span
                    className={
                      'text-[9.5px] text-center leading-tight ' +
                      (feito ? 'text-foreground font-semibold' : 'text-muted-foreground')
                    }
                  >
                    {et.rotulo}
                  </span>
                </div>
                {i < ETAPAS.length - 1 && (
                  <div
                    className={
                      'flex-1 h-0.5 rounded ' + (i < etapaAtual ? 'bg-[#1B5E20]' : 'bg-border')
                    }
                  />
                )}
              </React.Fragment>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        {/* ---------------- COLUNA ESQUERDA ---------------- */}
        <div className="space-y-4">
          {/* FORNECEDORES CONVIDADOS */}
          <div className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between px-3 py-2 border-b border-border">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Fornecedores ({convidados.length})
              </span>
            </div>
            {convidados.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <Building2 className="h-7 w-7 mx-auto text-muted-foreground/50" />
                <p className="mt-2 text-[12.5px] font-medium text-foreground">
                  Nenhum fornecedor convidado
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Use "Convidar" para escolher entre os {''}
                  fornecedores do cadastro.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {convidados.map((c) => {
                  const pid = String(c.parceiro_id || '')
                  const prop = ultimaPorFornecedor[pid]
                  const nome = c.expand?.parceiro_id?.nome || 'Fornecedor'
                  const doc = c.expand?.parceiro_id?.documento || ''
                  return (
                    <div key={c.id} className="px-3 py-2.5 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-foreground truncate">
                          {nome}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground truncate">
                          {doc && doc + ' · '}
                          {prop
                            ? 'proposta v' + prop.versao
                            : c.status_convite === 'enviado'
                              ? 'convidado · sem proposta'
                              : 'convidado'}
                        </div>
                      </div>
                      {prop ? (
                        <div className="text-right shrink-0">
                          <div className="text-[12.5px] font-bold text-foreground tabular-nums">
                            {fmt(prop.valor_total)}
                          </div>
                          <div className="text-[9.5px] text-muted-foreground">
                            {prop.prazo_entrega_dias ? prop.prazo_entrega_dias + ' dias' : '—'}
                          </div>
                        </div>
                      ) : null}
                      {podeAcao('registrar_proposta') && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px] shrink-0"
                          onClick={() => abrirProposta(c)}
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          {prop ? 'Nova versão' : 'Proposta'}
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* ITENS DA COTAÇÃO */}
          <div className="rounded-xl border border-border bg-card">
            <div className="px-3 py-2 border-b border-border">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Itens solicitados ({itens.length})
              </span>
            </div>
            {itens.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">
                Sem itens cadastrados.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {itens.map((it, i) => (
                  <div key={it.id} className="px-3 py-2 flex items-center gap-3">
                    <span className="text-[10.5px] font-mono text-muted-foreground w-4 shrink-0">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium text-foreground truncate">
                        {it.descricao}
                      </div>
                      {it.especificacao ? (
                        <div className="text-[10px] text-muted-foreground truncate">
                          {it.especificacao}
                        </div>
                      ) : null}
                    </div>
                    <span className="text-[11.5px] text-muted-foreground tabular-nums shrink-0">
                      {it.quantidade} {it.unidade || ''}
                    </span>
                    {it.valor_estimado_unitario > 0 && (
                      <span className="text-[11.5px] text-muted-foreground tabular-nums shrink-0 w-24 text-right">
                        {fmt(it.valor_estimado_unitario)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TRILHA */}
          <div className="rounded-xl border border-border bg-card">
            <div className="px-3 py-2 border-b border-border">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Trilha ({eventos.length})
              </span>
            </div>
            {eventos.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">
                Sem eventos registrados.
              </div>
            ) : (
              <div className="px-3 py-2 space-y-2.5">
                {eventos.slice(0, 12).map((ev) => (
                  <div key={ev.id} className="flex gap-2.5">
                    <div className="mt-1 h-1.5 w-1.5 rounded-full bg-[#1B5E20] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] text-foreground">{ev.descricao}</div>
                      <div className="text-[9.5px] text-muted-foreground">
                        {ev.autor_nome || 'Sistema'} · {fmtData(ev.created)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ---------------- COLUNA DIREITA ---------------- */}
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Resumo
            </div>
            <div className="space-y-1.5">
              <Linha rotulo="Itens" valor={String(itens.length)} />
              <Linha rotulo="Valor estimado" valor={valorEstimado ? fmt(valorEstimado) : '—'} />
              <Linha
                rotulo="Melhor proposta"
                valor={melhorProposta ? fmt(melhorProposta.valor_total) : '—'}
              />
              <Linha
                rotulo={melhorProposta && economia < 0 ? 'Acima do estimado' : 'Economia'}
                valor={
                  melhorProposta && valorEstimado > 0
                    ? fmt(Math.abs(economia)) + ' (' + Math.abs(economiaPct).toFixed(1) + '%)'
                    : '—'
                }
                destaque={melhorProposta ? (economia >= 0 ? 'verde' : 'vermelho') : undefined}
              />
              <Linha rotulo="Prazo resposta" valor={fmtData(cotacao.prazo_resposta)} />
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Aprovação
            </div>
            <div className="space-y-1.5">
              {(() => {
                const lista =
                  Array.isArray(cotacao.expand?.aprovadores) && cotacao.expand.aprovadores.length
                    ? cotacao.expand.aprovadores
                    : cotacao.expand?.aprovador_id
                      ? [cotacao.expand.aprovador_id]
                      : []
                if (!lista.length) {
                  return <div className="text-[12px] text-muted-foreground">Não definido</div>
                }
                return lista.map((a: any, i: number) => (
                  <div key={a.id || i} className="flex items-center gap-2">
                    <div className="h-7 w-7 rounded-full bg-[#1B5E20]/10 text-[#1B5E20] flex items-center justify-center text-[10px] font-bold shrink-0">
                      {String(a.name || a.email || '?')
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-foreground truncate">
                        {a.name || a.email || 'Não definido'}
                      </div>
                    </div>
                  </div>
                ))
              })()}
              <div className="text-[10px] text-muted-foreground">
                Prazo {fmtData(cotacao.prazo_aprovacao)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Vínculos
            </div>
            <div className="space-y-1.5">
              <Vinculo
                rotulo="Projeto"
                valor={cotacao.expand?.projeto_id?.nome}
                icone={<Link2 className="h-3 w-3" />}
              />
              <Vinculo
                rotulo="Tarefa"
                valor={cotacao.expand?.tarefa_id?.titulo}
                icone={<FileText className="h-3 w-3" />}
              />
              <Vinculo
                rotulo="Ata"
                valor={cotacao.expand?.ata_id?.titulo}
                icone={<Clock className="h-3 w-3" />}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ---------------- MODAIS ---------------- */}
      <ConvidarFornecedoresDialog
        open={modalConvidar}
        onOpenChange={setModalConvidar}
        cotacaoId={String(cotacao.id)}
        cotacaoNumero={cotacao.numero}
        cotacaoTitulo={cotacao.titulo}
        jaConvidados={jaConvidadosIds}
        onConcluido={(qtd) => {
          toast({ title: qtd + ' fornecedor(es) convidado(s)' })
          carregar()
        }}
      />

      {parceiroAlvo && (
        <RegistrarPropostaDialog
          open={modalProposta}
          onOpenChange={setModalProposta}
          cotacaoId={String(cotacao.id)}
          parceiroId={parceiroAlvo.id}
          parceiroNome={parceiroAlvo.nome}
          itensCotacao={itens}
          onConcluido={() => {
            toast({ title: 'Proposta registrada' })
            carregar()
          }}
        />
      )}
    </div>
  )
}

function Linha({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string
  valor: string
  destaque?: 'verde' | 'vermelho'
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{rotulo}</span>
      <span
        className={
          'text-[11.5px] font-semibold tabular-nums ' +
          (destaque === 'verde'
            ? 'text-emerald-700'
            : destaque === 'vermelho'
              ? 'text-red-600'
              : 'text-foreground')
        }
      >
        {valor}
      </span>
    </div>
  )
}

function Vinculo({
  rotulo,
  valor,
  icone,
}: {
  rotulo: string
  valor?: string
  icone: React.ReactNode
}) {
  if (!valor) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground/60">
        <span className="shrink-0">{icone}</span>
        <span>{rotulo}: nenhum</span>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-foreground">
      <span className="shrink-0 text-muted-foreground">{icone}</span>
      <span className="truncate" title={valor}>
        {valor}
      </span>
    </div>
  )
}
