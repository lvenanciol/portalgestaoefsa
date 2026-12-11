import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useGate } from '@/services/botoes-service'
import { exportarGrade } from '@/lib/exportar-grade'
import {
  ROTULO_STATUS,
  corStatus,
  carregarCotacao,
  montarComparativo,
  calcularEconomia,
  type StatusCotacao,
} from '@/services/cotacoes-service'
import { AprovacaoDialog } from '@/components/cotacoes/AprovacaoDialog'
import { useToast } from '@/hooks/use-toast'
import {
  ArrowLeft,
  Loader2,
  Download,
  Plus,
  Users,
  FileText,
  PencilLine,
  Send,
  Check,
  X,
  Trophy,
  CalendarClock,
  Link2,
  Building2,
} from 'lucide-react'

// ============================================================================
// TRILHA DA COTAÇÃO — Fase 4 (mockup 08)
// ============================================================================
//
// A linha do tempo vem de `cotacoes_eventos`, imutável por regra de coleção
// (update/delete = null): ninguém "corrige" o passado pela tela.
//
// A coluna da direita mostra o estado da DECISÃO: status, quem decidiu, prazo
// e dias restantes — e abre a aprovação.
//
// QUEM VÊ O BOTÃO: aprovador (em aguardando_aprovacao/aprovada) e
// solicitante/aprovador (em em_analise/devolvida, para reenviar). Quem decide
// de verdade é o hook `/backend/v1/cotacoes/decidir` — a tela só evita
// oferecer um botão que responderia 403.
// ============================================================================

const ICONE_EVENTO: Record<string, React.ReactNode> = {
  criacao: <Plus className="h-3 w-3" />,
  abertura: <Plus className="h-3 w-3" />,
  convite: <Users className="h-3 w-3" />,
  proposta_recebida: <FileText className="h-3 w-3" />,
  proposta_selecionada: <Trophy className="h-3 w-3" />,
  envio_aprovacao: <Send className="h-3 w-3" />,
  aprovacao: <Check className="h-3 w-3" />,
  reprovacao: <X className="h-3 w-3" />,
  solicitacao_alteracao: <PencilLine className="h-3 w-3" />,
  conclusao: <Check className="h-3 w-3" />,
  cancelamento: <X className="h-3 w-3" />,
  comentario: <PencilLine className="h-3 w-3" />,
}

const COR_EVENTO: Record<string, string> = {
  aprovacao: 'bg-emerald-600 text-white',
  conclusao: 'bg-emerald-600 text-white',
  reprovacao: 'bg-red-600 text-white',
  cancelamento: 'bg-red-600 text-white',
  solicitacao_alteracao: 'bg-amber-500 text-white',
  proposta_selecionada: 'bg-blue-600 text-white',
  envio_aprovacao: 'bg-[#1B5E20] text-white',
}

export default function CotacaoTrilhaPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cotacao, setCotacao] = useState<any>(null)
  const [itens, setItens] = useState<any[]>([])
  const [eventos, setEventos] = useState<any[]>([])
  const [convidados, setConvidados] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [itensProposta, setItensProposta] = useState<any[]>([])
  const [modalAprovacao, setModalAprovacao] = useState(false)

  const eu = (pb.authStore.record as any) || {}

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)
      setEventos(base.eventos)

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

      if (props.length > 0) {
        const filtro = props.map((p) => 'proposta_id = "' + String(p.id) + '"').join(' || ')
        try {
          setItensProposta(
            (await pb
              .collection('cotacoes_propostas_itens')
              .getFullList({ filter: filtro })) as any[],
          )
        } catch (_i) {
          setItensProposta([])
        }
      } else {
        setItensProposta([])
      }
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 240))
    } finally {
      setCarregando(false)
    }
  }, [id])

  useEffect(() => {
    carregar()
  }, [carregar])

  // o diálogo já fechou quando avisa; aqui só recarrega e informa o e-mail
  useEffect(() => {
    const ao = (ev: any) => {
      const r = (ev && ev.detail && ev.detail.resultado) || {}
      toast({
        title: 'Decisão registrada: ' + (ROTULO_STATUS[String(r.status)] || r.status || ''),
        description:
          r.email && r.email.enviado
            ? 'E-mail enfileirado para ' + r.email.para
            : 'Sem notificação por e-mail.',
      })
      carregar()
    }
    window.addEventListener('cotacao-decidida', ao as any)
    return () => window.removeEventListener('cotacao-decidida', ao as any)
  }, [toast, carregar])

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtDataHora = (v: any) => {
    if (!v) return '—'
    try {
      const d = new Date(v)
      if (isNaN(d.getTime())) return '—'
      const p = (n: number) => String(n).padStart(2, '0')
      return (
        p(d.getDate()) +
        '/' +
        p(d.getMonth() + 1) +
        '/' +
        d.getFullYear() +
        ' ' +
        p(d.getHours()) +
        ':' +
        p(d.getMinutes())
      )
    } catch (_) {
      return '—'
    }
  }

  const comparativo = useMemo(
    () => montarComparativo(itens, propostas, itensProposta, convidados),
    [itens, propostas, itensProposta, convidados],
  )
  const estimado = comparativo.estimadoPorItem
    ? comparativo.estimadoTotal
    : Number(cotacao?.valor_estimado) || 0
  const economia = useMemo(
    () => calcularEconomia(estimado, comparativo.baseEconomia),
    [estimado, comparativo.baseEconomia],
  )

  const status = String(cotacao?.status || 'rascunho') as StatusCotacao

  const diasRestantes = useMemo(() => {
    if (!cotacao || !cotacao.prazo_aprovacao) return null
    const d = new Date(String(cotacao.prazo_aprovacao).slice(0, 10) + 'T12:00:00')
    if (isNaN(d.getTime())) return null
    const hoje = new Date()
    hoje.setHours(12, 0, 0, 0)
    return Math.round((d.getTime() - hoje.getTime()) / (24 * 60 * 60 * 1000))
  }, [cotacao])

  // APROVADOR MÚLTIPLO (11/12/2026): a cotação pode ter mais de um aprovador
  // e qualquer um deles decide. `aprovador_id` (singular) continua valendo.
  const listaAprov = (() => {
    const l: string[] = Array.isArray(cotacao?.aprovador_ids)
      ? cotacao.aprovador_ids.map(String)
      : []
    const antigo = String(cotacao?.aprovador_id || '')
    if (antigo && l.indexOf(antigo) < 0) l.push(antigo)
    return l
  })()
  const nomesAprov = ((cotacao?.expand?.aprovadores as any[]) || [])
    .map((a: any) => a?.name || a?.email)
    .filter(Boolean)
  const souAprovador = listaAprov.indexOf(String(eu.id || '')) >= 0
  const souSolicitante = String(cotacao?.solicitante_id || '') === String(eu.id || '')

  // O que a tela oferece. O servidor recusa de novo — aqui só não se oferece
  // botão que já se sabe que daria 403.
  const podeDecidir =
    podeAcao('aprovar') &&
    ((status === 'aguardando_aprovacao' && souAprovador) ||
      ((status === 'em_analise' || status === 'devolvida') && (souSolicitante || souAprovador)) ||
      (status === 'aprovada' && souAprovador))

  const exportar = async () => {
    try {
      await exportarGrade('pdf', {
        titulo: 'Trilha — ' + (cotacao?.numero || '') + ' ' + (cotacao?.titulo || ''),
        cabecalho: [
          { rotulo: 'Status', valor: ROTULO_STATUS[status] || status },
          { rotulo: 'Estimado', valor: estimado > 0 ? fmt(estimado) : '—' },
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
          { titulo: 'Data', valor: (r: any) => fmtDataHora(r.created) },
          { titulo: 'Evento', valor: (r: any) => String(r.descricao || '') },
          { titulo: 'Tipo', valor: (r: any) => String(r.tipo || '') },
          { titulo: 'Autor', valor: (r: any) => String(r.autor_nome || 'Sistema') },
        ],
        linhas: eventos,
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
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando a trilha...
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
      {/* CABEÇALHO */}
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
            <span className="text-foreground font-semibold">Trilha</span>
          </div>
          <h1 className="text-xl lg:text-[23px] font-bold text-foreground tracking-tight mt-1">
            Trilha da cotação
          </h1>
          <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">{cotacao.titulo}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" className="h-9" onClick={exportar}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar
          </Button>
          {podeDecidir && (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={() => setModalAprovacao(true)}
            >
              <Check className="h-3.5 w-3.5 mr-1.5" /> Decidir
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        {/* LINHA DO TEMPO */}
        <div className="rounded-xl border border-border bg-card">
          <div className="px-3 py-2 border-b border-border">
            <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Histórico ({eventos.length})
            </span>
          </div>
          {eventos.length === 0 ? (
            <div className="px-3 py-10 text-center text-[12px] text-muted-foreground">
              Sem eventos registrados.
            </div>
          ) : (
            <div className="px-4 py-3">
              {eventos.map((ev, i) => {
                const tipo = String(ev.tipo || '')
                const cor = COR_EVENTO[tipo] || 'bg-[#1B5E20] text-white'
                return (
                  <div key={ev.id} className="flex gap-3">
                    <div className="flex flex-col items-center shrink-0">
                      <div
                        className={
                          'h-6 w-6 rounded-full flex items-center justify-center shadow-xs ' + cor
                        }
                      >
                        {ICONE_EVENTO[tipo] || (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        )}
                      </div>
                      {i < eventos.length - 1 && <div className="w-px flex-1 bg-border my-0.5" />}
                    </div>
                    <div className="min-w-0 flex-1 pb-4">
                      <div className="text-[12.5px] text-foreground leading-snug">
                        {ev.descricao}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {ev.autor_nome || 'Sistema'}
                        {ev.autor_area ? ' · ' + ev.autor_area : ''} · {fmtDataHora(ev.created)}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* COLUNA DIREITA */}
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Decisão
            </div>
            <div
              className={
                'rounded-lg border px-2.5 py-2 ' +
                (status === 'aguardando_aprovacao'
                  ? 'border-amber-200 bg-amber-50'
                  : status === 'aprovada' || status === 'concluida'
                    ? 'border-emerald-200 bg-emerald-50'
                    : status === 'reprovada' || status === 'cancelada'
                      ? 'border-red-200 bg-red-50'
                      : 'border-border bg-muted/30')
              }
            >
              <div className="text-[12px] font-bold text-foreground">
                {ROTULO_STATUS[status] || status}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                {cotacao.decidido_em ? (
                  <>
                    por{' '}
                    {cotacao.expand?.decidido_por?.name ||
                      cotacao.expand?.decidido_por?.email ||
                      '—'}{' '}
                    em {fmtDataHora(cotacao.decidido_em)}
                  </>
                ) : (
                  <>
                    Aprovador{nomesAprov.length > 1 ? 'es' : ''}:{' '}
                    {nomesAprov.length
                      ? nomesAprov.join(', ')
                      : cotacao.expand?.aprovador_id?.name ||
                        cotacao.expand?.aprovador_id?.email ||
                        'não definido'}
                  </>
                )}
              </div>
            </div>

            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">Prazo de aprovação</span>
                <span className="text-[11.5px] font-semibold text-foreground tabular-nums">
                  {cotacao.prazo_aprovacao
                    ? String(cotacao.prazo_aprovacao).slice(0, 10).split('-').reverse().join('/')
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">Dias restantes</span>
                <span
                  className={
                    'text-[11.5px] font-semibold tabular-nums ' +
                    (diasRestantes === null
                      ? 'text-foreground'
                      : diasRestantes < 0
                        ? 'text-red-600'
                        : diasRestantes <= 1
                          ? 'text-amber-600'
                          : 'text-foreground')
                  }
                >
                  {diasRestantes === null ? '—' : diasRestantes < 0 ? 'vencido' : diasRestantes}
                </span>
              </div>
            </div>

            {cotacao.justificativa ? (
              <div className="mt-2 rounded border-l-2 border-[#1B5E20] bg-muted/40 px-2 py-1.5 text-[11px] text-foreground">
                {cotacao.justificativa}
              </div>
            ) : null}

            {souAprovador && status === 'aguardando_aprovacao' ? (
              <p className="mt-2 text-[10px] text-[#1B5E20] font-semibold">
                Você é o aprovador desta cotação.
              </p>
            ) : null}
            {!souAprovador && status === 'aguardando_aprovacao' ? (
              <p className="mt-2 text-[10px] text-muted-foreground">
                Aguardando decisão do aprovador.
              </p>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Contexto
            </div>
            <div className="space-y-1.5">
              <Ctx
                icone={<Building2 className="h-3 w-3" />}
                rotulo="Empresa"
                valor={cotacao.empresa}
              />
              <Ctx
                icone={<FileText className="h-3 w-3" />}
                rotulo="Centro de resultado"
                valor={cotacao.centro_resultado}
              />
              <Ctx
                icone={<Link2 className="h-3 w-3" />}
                rotulo="Projeto"
                valor={cotacao.expand?.projeto_id?.nome}
              />
              <Ctx
                icone={<FileText className="h-3 w-3" />}
                rotulo="Tarefa"
                valor={cotacao.expand?.tarefa_id?.titulo}
              />
              <Ctx
                icone={<CalendarClock className="h-3 w-3" />}
                rotulo="Ata"
                valor={cotacao.expand?.ata_id?.titulo}
              />
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Valores
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">Estimado</span>
                <span className="text-[11.5px] font-semibold text-foreground tabular-nums">
                  {estimado > 0 ? fmt(estimado) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">Proposta base</span>
                <span className="text-[11.5px] font-semibold text-foreground tabular-nums">
                  {comparativo.baseEconomia ? fmt(comparativo.baseEconomia.total) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {comparativo.baseEconomia && economia.economia < 0
                    ? 'Acima do estimado'
                    : 'Economia'}
                </span>
                <span
                  className={
                    'text-[11.5px] font-bold tabular-nums ' +
                    (economia.economia > 0
                      ? 'text-emerald-700'
                      : economia.economia < 0
                        ? 'text-red-600'
                        : 'text-foreground')
                  }
                >
                  {comparativo.baseEconomia && estimado > 0
                    ? fmt(Math.abs(economia.economia))
                    : '—'}
                </span>
              </div>
            </div>
            <div className="mt-2 pt-2 border-t border-border">
              <span
                className={
                  'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ' +
                  corStatus(status)
                }
              >
                {ROTULO_STATUS[status] || status}
              </span>
            </div>
          </div>
        </div>
      </div>

      <AprovacaoDialog
        open={modalAprovacao}
        onOpenChange={setModalAprovacao}
        cotacao={cotacao}
        valorEscolhido={comparativo.baseEconomia ? comparativo.baseEconomia.total : 0}
        fornecedorEscolhido={comparativo.baseEconomia ? comparativo.baseEconomia.fornecedor : ''}
        estimado={estimado}
        usuarioId={String(eu.id || '')}
        onConcluido={() => {}}
      />
    </div>
  )
}

function Ctx({ icone, rotulo, valor }: { icone: React.ReactNode; rotulo: string; valor?: string }) {
  return (
    <div className="flex items-start gap-1.5 text-[11px]">
      <span className="text-muted-foreground mt-0.5 shrink-0">{icone}</span>
      <span className="text-muted-foreground shrink-0">{rotulo}:</span>
      <span className={valor ? 'text-foreground truncate' : 'text-muted-foreground/60'}>
        {valor || 'nenhum'}
      </span>
    </div>
  )
}
