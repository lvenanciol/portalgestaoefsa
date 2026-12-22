import React, { useState, useEffect, useMemo } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Loader2, Check, X, PencilLine, Send, AlertTriangle, Info } from 'lucide-react'
import { decidirCotacao, type AcaoDecisao, type StatusCotacao } from '@/services/cotacoes-service'
import pb from '@/lib/pocketbase/client'

// ============================================================================
// APROVAÇÃO DA COTAÇÃO — Fase 4 (mockup 07)
// ============================================================================
//
// NOTIFICAÇÃO: o mockup mostra "e-mail e WhatsApp". Aqui só o E-MAIL é
// oferecido porque é o único canal que o projeto entrega de verdade (fila
// `emails_fila` drenada pelo cron). WhatsApp existe como configuração de
// conta, não como envio — prometer na tela seria mentir.
// ============================================================================

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  cotacao: any
  /** total da proposta selecionada (ou menor total), calculado pela tela */
  valorEscolhido: number
  fornecedorEscolhido: string
  estimado: number
  /** quem é o usuário da sessão, para saber se é ele o aprovador */
  usuarioId: string
  /** itens da cotação — para a decisão PARCIAL (item c, 22/12/2026) */
  itens?: any[]
  onConcluido?: () => void
}

type Opcao = {
  acao: AcaoDecisao
  rotulo: string
  icone: React.ReactNode
  exigeJustificativa: boolean
  disponivel: (status: StatusCotacao) => boolean
}

/**
 * DECISÕES DISPONÍVEIS POR STATUS — corrigido 22/12/2026 (item b do dono).
 * ======================================================================
 * O DONO: "botão 'enviar para aprovação' não permite aprovar", com print do
 * modal oferecendo SÓ "Cancelar cotação".
 *
 * CAUSA RAIZ: `aprovar`, `solicitar_alteracao` e `reprovar` só existiam em
 * `aguardando_aprovacao`. Mas enviar para aprovação leva a cotação a esse
 * status — e ENQUANTO ela está em `aberta` (todas estão) o modal não oferecia
 * decisão nenhuma. Ficou comprovado no print.
 *
 * AGORA a decisão existe onde o dono precisa dela:
 *   aberta | em_analise | aguardando_aprovacao | devolvida -> decidir
 *   rascunho | aberta | em_analise | devolvida            -> enviar
 * E `aberta` também pode enviar, para o fluxo curto: abrir -> enviar -> decidir.
 */
const STATUS_DECIDE = ['aberta', 'em_analise', 'aguardando_aprovacao', 'devolvida']
const STATUS_ENVIA = ['rascunho', 'aberta', 'em_analise', 'devolvida']

const OPCOES: Opcao[] = [
  {
    acao: 'aprovar',
    rotulo: 'Aprovar',
    icone: <Check className="h-3.5 w-3.5" />,
    exigeJustificativa: false,
    disponivel: (s) => STATUS_DECIDE.indexOf(s) >= 0,
  },
  {
    acao: 'solicitar_alteracao',
    rotulo: 'Solicitar alteração',
    icone: <PencilLine className="h-3.5 w-3.5" />,
    exigeJustificativa: true,
    disponivel: (s) => STATUS_DECIDE.indexOf(s) >= 0,
  },
  {
    acao: 'reprovar',
    rotulo: 'Reprovar',
    icone: <X className="h-3.5 w-3.5" />,
    exigeJustificativa: true,
    disponivel: (s) => STATUS_DECIDE.indexOf(s) >= 0,
  },
  {
    acao: 'enviar_aprovacao',
    rotulo: 'Enviar para aprovação',
    icone: <Send className="h-3.5 w-3.5" />,
    exigeJustificativa: false,
    disponivel: (s) => STATUS_ENVIA.indexOf(s) >= 0,
  },
  {
    acao: 'cancelar',
    rotulo: 'Cancelar cotação',
    icone: <X className="h-3.5 w-3.5" />,
    exigeJustificativa: true,
    disponivel: (s) =>
      ['rascunho', 'aberta', 'em_analise', 'devolvida', 'aprovada', 'reprovada'].indexOf(s) >= 0,
  },
]

export function AprovacaoDialog({
  open,
  onOpenChange,
  cotacao,
  valorEscolhido,
  fornecedorEscolhido,
  estimado,
  usuarioId,
  itens,
  onConcluido,
}: Props) {
  const [acao, setAcao] = useState<AcaoDecisao | null>(null)
  const [justificativa, setJustificativa] = useState('')
  const [notificarEmail, setNotificarEmail] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  const status = String(cotacao?.status || 'rascunho') as StatusCotacao

  useEffect(() => {
    if (!open) return
    setAcao(null)
    setJustificativa('')
    setNotificarEmail(true)
    setErro('')
  }, [open])

  const disponiveis = useMemo(() => OPCOES.filter((o) => o.disponivel(status)), [status])
  const escolhida = disponiveis.filter((o) => o.acao === acao)[0] || null

  const economia = estimado > 0 && valorEscolhido > 0 ? estimado - valorEscolhido : 0
  const economiaPct = estimado > 0 ? (economia / estimado) * 100 : 0

  // APROVADOR MÚLTIPLO (11/12/2026): qualquer um dos aprovadores decide.
  const listaAprovadores = (() => {
    const l: string[] = Array.isArray(cotacao?.aprovador_ids)
      ? cotacao.aprovador_ids.map(String)
      : []
    const antigo = String(cotacao?.aprovador_id || '')
    if (antigo && l.indexOf(antigo) < 0) l.push(antigo)
    return l
  })()
  const souAprovador = listaAprovadores.indexOf(String(usuarioId || '')) >= 0
  const nomesAprov = (cotacao?.expand?.aprovadores as any[]) || []
  const aprovadorNome =
    nomesAprov.length > 0
      ? nomesAprov
          .map((a: any) => a?.name || a?.email)
          .filter(Boolean)
          .join(', ')
      : cotacao?.expand?.aprovador_id?.name ||
        cotacao?.expand?.aprovador_id?.email ||
        'não definido'

  /**
   * DECISÃO PARCIAL POR ITEM — item c do dono, 22/12/2026.
   * =====================================================
   * O DONO: "permitir aprovar itens parciais da cotação AO INVÉS DE TODOS".
   *
   * A rota `/cotacoes/decidir-item` já existia, mas só era alcançável pelos
   * botões ✓/✗ dentro da lista de itens. O APROVADOR decide pelo modal — e
   * ali não havia item nenhum, só a decisão do todo. Agora o modal lista os
   * itens com marcar/desmarcar, e o valor aprovado passa a ser a soma dos
   * itens marcados, não o total cheio.
   *
   * `escolhaItens` começa com TODOS marcados (aprovar tudo é o caso comum) e
   * o aprovador desmarca o que recusa.
   */
  const listaItens = Array.isArray(itens) ? itens : []
  const [escolhaItens, setEscolhaItens] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!open) return
    const m: Record<string, boolean> = {}
    for (const it of listaItens) {
      /* item já recusado antes continua desmarcado */
      m[String(it.id)] = String(it.aprovacao_item || 'pendente') !== 'reprovado'
    }
    setEscolhaItens(m)
  }, [open, itens])

  const algumDesmarcado = listaItens.some((it) => escolhaItens[String(it.id)] === false)

  /**
   * MOTIVO POR ITEM — pendência 1, 22/12/2026.
   * ===========================================
   * Antes o item recusado recebia a justificativa GERAL da cotação. Agora o
   * aprovador pode escrever o motivo daquele item, que é o que a trilha
   * registra e o que o fornecedor precisa saber.
   */
  const [motivoItem, setMotivoItem] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!open) return
    setMotivoItem({})
  }, [open, itens])

  const totalMarcado = listaItens.reduce(function (s, it) {
    if (escolhaItens[String(it.id)] === false) return s
    return s + (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0)
  }, 0)
  /** valor que a decisão aprova: o total dos itens marcados quando há itens */
  const valorAprovado = listaItens.length ? totalMarcado : valorEscolhido

  const bloqueio = (() => {
    if (!escolhida) return ''
    if (escolhida.exigeJustificativa && !justificativa.trim())
      return 'A justificativa é obrigatória para ' + escolhida.rotulo.toLowerCase() + '.'
    if ((acao === 'aprovar' || acao === 'reprovar') && !souAprovador) {
      // o servidor recusa de novo; aqui é só para não deixar clicar à toa
      return 'Só o aprovador da cotação (' + aprovadorNome + ') pode aprovar ou reprovar.'
    }
    return ''
  })()

  const confirmar = async () => {
    if (!acao || salvando || bloqueio) return
    setSalvando(true)
    setErro('')
    try {
      /**
       * DECISÃO PARCIAL: grava item por item ANTES da decisão do todo.
       * O que ficou desmarcado vira `reprovado` com o SEU motivo (pendência 1).
       * Assim a cotação pode ser APROVADA com itens recusados — que é o
       * pedido do dono ("ao invés de todos").
       */
      try {
        if (listaItens.length && (acao === 'aprovar' || acao === 'reprovar')) {
          const mudancas = listaItens
            .map(function (it) {
              const marcado = escolhaItens[String(it.id)] !== false
              const alvo = marcado ? 'aprovado' : 'reprovado'
              if (String(it.aprovacao_item || 'pendente') === alvo) return null
              return {
                id: String(it.id),
                aprovacao: alvo,
                motivo: marcado
                  ? ''
                  : String(motivoItem[String(it.id)] || '').trim() ||
                    justificativa.trim() ||
                    'Item recusado na aprovação',
              }
            })
            .filter(Boolean)
          if (mudancas.length) {
            await pb.send('/backend/v1/cotacoes/decidir-item', {
              method: 'POST',
              body: { cotacao_id: String(cotacao.id), itens: mudancas },
            })
          }
        }
      } catch (eIt) {
        /* não impede a decisão do todo — mas avisa */
        setErro('Itens: ' + String((eIt as any)?.message || eIt).slice(0, 140))
      }
      const r = await decidirCotacao(String(cotacao.id), acao, justificativa.trim(), notificarEmail)
      if (onConcluido) onConcluido()
      onOpenChange(false)
      // O aviso do resultado é dado pela tela que abriu (toast com o e-mail).
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('cotacao-decidida', {
            detail: { resultado: r, acao: acao },
          }),
        )
      }
    } catch (e: any) {
      const dados = e?.response?.data || e?.data || null
      let detalhe = ''
      if (dados && typeof dados === 'object') {
        for (const campo of Object.keys(dados)) {
          const info = dados[campo]
          if (info && typeof info === 'object' && info.message)
            detalhe += (detalhe ? ' · ' : '') + campo + ': ' + info.message
        }
      }
      setErro(
        detalhe ||
          String(e?.response?.message || e?.message || e).slice(0, 240) ||
          'Não foi possível registrar a decisão.',
      )
    } finally {
      setSalvando(false)
    }
  }

  const fmt = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[640px] bg-background border-border">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-foreground">
            Aprovação da cotação
          </DialogTitle>
          <p className="text-[11.5px] text-muted-foreground mt-0.5">
            <span className="font-mono">{cotacao?.numero}</span>
            {cotacao?.titulo ? ' · ' + cotacao.titulo : ''}
          </p>
        </DialogHeader>

        {/* ------- RESUMO DA DECISÃO ------- */}
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground font-semibold">
              Fornecedor escolhido
            </div>
            <div
              className="text-[12px] font-semibold text-foreground truncate"
              title={fornecedorEscolhido}
            >
              {fornecedorEscolhido || '—'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground font-semibold">
              Valor aprovado
            </div>
            <div className="text-[12px] font-bold text-foreground tabular-nums">
              {valorAprovado > 0 ? fmt(valorAprovado) : '—'}
            </div>
            {algumDesmarcado ? (
              <div className="text-[9px] text-amber-700 font-semibold">
                parcial (de {fmt(valorEscolhido)})
              </div>
            ) : null}
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground font-semibold">
              {economia < 0 ? 'Acima do estimado' : 'Economia'}
            </div>
            <div
              className={
                'text-[12px] font-bold tabular-nums ' +
                (economia > 0
                  ? 'text-emerald-700'
                  : economia < 0
                    ? 'text-red-600'
                    : 'text-foreground')
              }
            >
              {estimado > 0 && valorEscolhido > 0
                ? fmt(Math.abs(economia)) + ' (' + Math.abs(economiaPct).toFixed(1) + '%)'
                : '—'}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground -mt-1">
          Solicitante:{' '}
          <strong className="text-foreground">
            {cotacao?.expand?.solicitante_id?.name ||
              cotacao?.expand?.solicitante_id?.email ||
              'não informado'}
          </strong>
          {cotacao?.centro_resultado ? ' · ' + cotacao.centro_resultado : ''}
          {' · Aprovador: '}
          <strong className={souAprovador ? 'text-foreground' : 'text-amber-700'}>
            {aprovadorNome}
          </strong>
        </p>

        {/* ------- ITENS: APROVAÇÃO PARCIAL (item c, 22/12/2026) ------- */}
        {listaItens.length > 0 ? (
          <div className="mt-1 rounded-lg border border-border">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-border bg-muted/30">
              <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground font-semibold">
                Itens ({listaItens.length}) — desmarque o que NÃO aprova
              </span>
              <button
                type="button"
                className="text-[10px] text-[#1B5E20] font-semibold hover:underline"
                onClick={() => {
                  const todos = !algumDesmarcado
                  const m: Record<string, boolean> = {}
                  for (const it of listaItens) m[String(it.id)] = !todos
                  setEscolhaItens(m)
                }}
              >
                {algumDesmarcado ? 'marcar todos' : 'desmarcar todos'}
              </button>
            </div>
            <div className="max-h-[168px] overflow-auto divide-y divide-border">
              {listaItens.map((it, i) => {
                const marcado = escolhaItens[String(it.id)] !== false
                const q = Number(it.quantidade) || 0
                const u = Number(it.valor_estimado_unitario) || 0
                return (
                  <div key={String(it.id)} className="px-3 py-1.5 hover:bg-muted/30">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={(ev) =>
                          setEscolhaItens({ ...escolhaItens, [String(it.id)]: ev.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-[#1B5E20] shrink-0"
                      />
                      <span className="text-[10px] font-mono text-muted-foreground w-4 shrink-0">
                        {i + 1}
                      </span>
                      <span
                        className={
                          'text-[11.5px] flex-1 min-w-0 truncate ' +
                          (marcado ? 'text-foreground' : 'text-muted-foreground line-through')
                        }
                        title={String(it.descricao || '')}
                      >
                        {it.descricao}
                      </span>
                      <span className="text-[10.5px] text-muted-foreground tabular-nums shrink-0">
                        {q} {it.unidade || ''}
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums shrink-0 w-24 text-right">
                        {fmt(q * u)}
                      </span>
                    </div>
                    {/* MOTIVO DO ITEM — pendência 1, 22/12/2026.
                        Aparece só quando o item está desmarcado (vai ser
                        recusado): o aprovador diz POR QUE aquele item não
                        passa, e é esse texto que fica na trilha. */}
                    {!marcado ? (
                      <input
                        type="text"
                        value={motivoItem[String(it.id)] || ''}
                        onChange={(ev) =>
                          setMotivoItem({ ...motivoItem, [String(it.id)]: ev.target.value })
                        }
                        placeholder="Motivo da recusa deste item (opcional)"
                        className="mt-1 ml-5 w-[calc(100%-1.25rem)] rounded border border-red-200 bg-red-50/40 px-2 py-1 text-[10.5px] text-foreground placeholder:text-red-300 focus:outline-none focus:ring-1 focus:ring-red-300"
                      />
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* ------- DECISÃO ------- */}
        <div className="mt-1">
          <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
            Sua decisão
          </Label>
          {disponiveis.length === 0 ? (
            <div className="mt-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-[11.5px] text-muted-foreground">
              Não há decisão disponível para uma cotação com status{' '}
              <strong className="text-foreground">{status}</strong>.
            </div>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {disponiveis.map((o) => {
                const ativa = acao === o.acao
                const destrutiva = o.acao === 'reprovar' || o.acao === 'cancelar'
                return (
                  <button
                    key={o.acao}
                    type="button"
                    onClick={() => setAcao(o.acao)}
                    className={
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] font-semibold transition ' +
                      (ativa
                        ? destrutiva
                          ? 'border-red-300 bg-red-50 text-red-700'
                          : 'border-[#1B5E20] bg-[#1B5E20] text-white'
                        : 'border-border bg-background text-foreground hover:border-foreground/30')
                    }
                  >
                    {o.icone}
                    {o.rotulo}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* ------- JUSTIFICATIVA ------- */}
        <div className="mt-1">
          <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
            Justificativa
            {escolhida?.exigeJustificativa ? (
              <span className="text-red-600 ml-1">*</span>
            ) : (
              <span className="normal-case font-normal text-muted-foreground/70 ml-1">
                (opcional)
              </span>
            )}
          </Label>
          <Textarea
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            rows={3}
            placeholder="Descreva o motivo da decisão (obrigatório para reprovar ou solicitar alteração)"
            className="mt-1 text-xs"
          />
          <p className="text-[10px] text-muted-foreground mt-1 inline-flex items-center gap-1">
            <Info className="h-2.5 w-2.5" />
            Fica registrado na trilha da cotação com seu nome e a data.
          </p>
        </div>

        {/* ------- NOTIFICAÇÃO ------- */}
        <label className="flex items-start gap-1.5 text-[11.5px] text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={notificarEmail}
            onChange={(e) => setNotificarEmail(e.target.checked)}
            className="h-3.5 w-3.5 mt-0.5 accent-[#1B5E20] shrink-0"
          />
          <span>
            Notificar por e-mail
            <span className="text-muted-foreground">
              {' '}
              — vai para {souAprovador ? 'o solicitante' : 'o aprovador'}, pela fila do portal.
              WhatsApp não é oferecido: o canal não está implementado neste projeto.
            </span>
          </span>
        </label>

        {bloqueio ? (
          <div className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
            <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
            <span>{bloqueio}</span>
          </div>
        ) : null}

        {erro ? (
          <div className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
            <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
            <span>{erro}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={salvando}
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            className="bg-[#1B5E20] hover:bg-[#164a19] text-white"
            onClick={() => void confirmar()}
            disabled={!acao || salvando || !!bloqueio}
          >
            {salvando ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : escolhida ? (
              <span className="mr-1.5">{escolhida.icone}</span>
            ) : null}
            {escolhida ? escolhida.rotulo : 'Confirmar'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
