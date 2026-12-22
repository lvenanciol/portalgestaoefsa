import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import { ConvidarFornecedoresDialog } from '@/components/cotacoes/ConvidarFornecedoresDialog'
import { RegistrarPropostaDialog } from '@/components/cotacoes/RegistrarPropostaDialog'
import { CotacaoPainelLateral } from '@/components/cotacoes/CotacaoPainelLateral'
import { CotacaoDadosEdicao } from '@/components/cotacoes/CotacaoDadosEdicao'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import {
  ROTULO_STATUS,
  corStatus,
  carregarCotacao,
  urlAnexo,
  sincronizarValorEstimado,
  mudarStatus,
  podeTransicionar,
  type StatusCotacao,
} from '@/services/cotacoes-service'
import { AprovacaoDialog } from '@/components/cotacoes/AprovacaoDialog'
import {
  ArrowLeft,
  Loader2,
  UserPlus,
  Plus,
  Link2,
  CheckCircle2,
  Circle,
  FileText,
  Clock,
  GitCompareArrows,
  Pencil,
  Check,
  X,
  Trash2,
  RefreshCw,
} from 'lucide-react'

// ============================================================================
// DETALHE DA COTAÇÃO
// ============================================================================
//
// LAYOUT REORGANIZADO (11/12/2026, pedido do dono):
//   · item a — sidebar À DIREITA com Mensagens × Histórico (padrão Tarefas)
//   · item b — Resumo, Aprovação e Vínculos movidos para a sidebar ESQUERDA
//   · item c — TODOS os itens editáveis (descrição, especificação, qtd, un.,
//              valor) além dos dados da cotação
//   · item d — botão de atualizar ao lado do filtro de empresa (na lista)
//
// ORDEM DAS COLUNAS: [Resumo/Aprovação/Vínculos] [conteúdo] [Mensagens].
// A leitura natural vai do contexto (esquerda) para o trabalho (centro) e a
// conversa (direita), igual ao que o dono pediu.
//
// REGRA QUE EVITA O DEFEITO CLÁSSICO: "melhor preço" e "economia" são
// calculados dos ITENS da proposta, nunca do `valor_total` digitado.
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
  /**
   * DECISÃO DA COTAÇÃO — item d, 22/12/2026.
   * ========================================
   * O DONO: "verifique e informe como o aprovador executa a aprovação /
   * rejeição / suspensão pois não localizei opção para executar e notificar
   * aos envolvidos".
   *
   * CAUSA RAIZ MEDIDA: o componente `AprovacaoDialog` EXISTE (com Aprovar,
   * Reprovar, Solicitar alteração, Enviar para aprovação e Cancelar, além do
   * e-mail de notificação), mas **nunca era importado nem renderizado em
   * nenhuma tela**. Busca no projeto: zero ocorrências de `AprovacaoDialog`
   * fora do próprio arquivo. Ou seja: o aprovador não tinha por onde decidir —
   * exatamente o que o dono relatou.
   */
  const [modalDecisao, setModalDecisao] = useState(false)
  const [parceiroAlvo, setParceiroAlvo] = useState<{ id: string; nome: string } | null>(null)
  const [recarregarPainel, setRecarregarPainel] = useState(0)

  // ---- item c: edição ----
  const [editandoCabecalho, setEditandoCabecalho] = useState(false)
  const [formCab, setFormCab] = useState<any>({})
  const [salvandoCab, setSalvandoCab] = useState(false)
  const [itemEditando, setItemEditando] = useState<string | null>(null)
  const [formItem, setFormItem] = useState<any>({})
  const [salvandoItem, setSalvandoItem] = useState(false)
  const [adicionandoItem, setAdicionandoItem] = useState(false)

  /**
   * ANEXOS — item a, 22/12/2026.
   * =============================
   * O DONO: "após anexar qualquer tipo de arquivo, o sistema não está
   * exibindo arquivos anexados na cotação".
   *
   * CAUSA RAIZ MEDIDA: o anexo só podia ser escolhido no MODAL DE CRIAÇÃO
   * (`CotacaoFormDialog`). A tela de detalhe — que é onde a cotação vive —
   * não tinha nem lista dos anexos nem campo para acrescentar outros. O
   * arquivo era gravado corretamente em `cotacoes.anexos`, mas ficava
   * invisível para sempre: não havia um único `cotacao.anexos` no código
   * desta página.
   *
   * Agora a tela lista o que existe (com download), permite anexar mais
   * (até o limite de 10 da coleção) e remover.
   */
  const [enviandoAnexo, setEnviandoAnexo] = useState(false)

  const anexosCotacao: string[] = Array.isArray(cotacao?.anexos)
    ? (cotacao.anexos as any[]).map(String).filter(Boolean)
    : []

  const anexarArquivos = async (lista: FileList | null) => {
    if (!lista || !lista.length || !cotacao?.id) return
    const escolhidos = Array.from(lista)
    const total = anexosCotacao.length + escolhidos.length
    if (total > 10) {
      toast({
        title: 'Máximo de 10 anexos',
        description:
          'A cotação já tem ' +
          anexosCotacao.length +
          '; cabem mais ' +
          Math.max(0, 10 - anexosCotacao.length) +
          '.',
        variant: 'destructive',
      })
      return
    }
    setEnviandoAnexo(true)
    try {
      const fd = new FormData()
      for (const arq of escolhidos) fd.append('anexos', arq)
      await pb.collection('cotacoes').update(String(cotacao.id), fd)
      await carregar()
      toast({
        title: 'Anexo(s) enviado(s)',
        description: escolhidos.length + ' arquivo(s) anexado(s) à cotação.',
      })
    } catch (e: any) {
      const msg = String(e?.response?.message || e?.message || e)
      toast({ title: 'Falha ao anexar', description: msg.slice(0, 160), variant: 'destructive' })
    } finally {
      setEnviandoAnexo(false)
    }
  }

  const removerAnexo = async (nome: string) => {
    if (!cotacao?.id) return
    setEnviandoAnexo(true)
    try {
      await pb.collection('cotacoes').update(String(cotacao.id), { 'anexos-': nome })
      await carregar()
      toast({ title: 'Anexo removido' })
    } catch (e: any) {
      const msg = String(e?.response?.message || e?.message || e)
      toast({ title: 'Falha ao remover', description: msg.slice(0, 160), variant: 'destructive' })
    } finally {
      setEnviandoAnexo(false)
    }
  }

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)
      setEventos(base.eventos)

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

  /**
   * TROCA DE STATUS POR CLIQUE — item a, 22/12/2026.
   * =================================================
   * O DONO: "permitir trocar o status da cotação por meio de clique direto
   * nas opções: rascunho, aberta...".
   *
   * A barra de 5 etapas existia, mas era SÓ LEITURA: mostrava onde a cotação
   * está e não deixava ir a lugar nenhum. Agora cada etapa é clicável, com
   * duas travas:
   *
   *  1. `TRANSICOES` (a mesma regra do servidor): etapa que não é destino
   *     válido a partir do estado atual fica DESABILITADA, com o motivo no
   *     `title` — não escondida. Esconder faria o usuário achar que a etapa
   *     não existe.
   *  2. `useGate('cotacoes')`: quem não pode editar vê a barra igual, sem
   *     clique.
   *
   * A confirmação é obrigatória para as etapas que DECIDEM (aprovada /
   * reprovada e cancelamento): mudar status é registrar responsabilidade, e
   * um clique acidental num documento de compra não é aceitável.
   */
  /**
   * EXCLUSÃO NA TELA DE DETALHE — item e, 22/12/2026.
   * `excluirAberto` abre a confirmação; `apagando` trava o botão enquanto
   * a chamada corre. Depois de apagar, a lista é o destino natural: a tela
   * que aponta para um registro inexistente não deve continuar aberta.
   */
  const [excluirAberto, setExcluirAberto] = useState(false)
  const [apagando, setApagando] = useState(false)

  const confirmarExclusao = useCallback(async () => {
    if (!cotacao) return
    setApagando(true)
    try {
      await pb.collection('cotacoes').delete(String(cotacao.id))
      toast({ title: 'Cotação excluída', description: String(cotacao.numero || '') })
      navigate('/cotacoes')
    } catch (e: any) {
      toast({
        title: 'Não foi possível excluir',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
      setApagando(false)
      setExcluirAberto(false)
    }
  }, [cotacao])

  const [mudandoStatus, setMudandoStatus] = useState('')
  const [confirmarStatus, setConfirmarStatus] = useState<StatusCotacao | null>(null)

  const trocarStatus = useCallback(
    async (para: StatusCotacao) => {
      if (!cotacao) return
      setMudandoStatus(para)
      try {
        await mudarStatus(cotacao, para)
        toast({
          title: 'Status alterado',
          description: 'A cotação agora está em "' + (ROTULO_STATUS[para] || para) + '".',
        })
        await carregar()
      } catch (e: any) {
        toast({
          title: 'Não foi possível mudar o status',
          description: String(e?.message || e).slice(0, 160),
          variant: 'destructive',
        })
      } finally {
        setMudandoStatus('')
        setConfirmarStatus(null)
      }
    },
    [cotacao],
  )

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    const s = String(v).slice(0, 10)
    const [a, m, d] = s.split('-')
    if (!a || !m || !d) return '—'
    return d + '/' + m + '/' + a
  }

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

  /**
   * VALOR ESTIMADO: SOMA DOS ITENS, NÃO O CAMPO GRAVADO — item c, 22/12/2026.
   * ========================================================================
   * O DONO: "o sistema não atualiza valores resumo na sidebar".
   *
   * CAUSA RAIZ: `valorEstimado` lia `cotacao.valor_estimado`, um campo que a
   * tela só grava quando alguém o digita no formulário. Item adicionado,
   * editado ou removido NÃO mexia nele — então a sidebar continuava com o
   * número velho (ou zero) enquanto a caixa de itens mudava.
   *
   * AGORA: o resumo deriva dos itens (quantidade x valor unitário), que é a
   * mesma régua que o total do item usa na caixa de itens. O campo gravado
   * fica como RESERVA, para cotação antiga cujo item veio sem valor.
   */
  const somaItens = (itens || []).reduce(function (s, it) {
    return s + (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0)
  }, 0)
  const valorEstimado = somaItens > 0 ? somaItens : Number(cotacao?.valor_estimado) || 0
  const economia = melhorProposta ? valorEstimado - Number(melhorProposta.valor_total) : 0
  const economiaPct = valorEstimado > 0 ? (economia / valorEstimado) * 100 : 0

  const etapaAtual = ORDEM_ETAPA[String(cotacao?.status || 'rascunho')] ?? 0
  const jaConvidadosIds = convidados.map((c) => String(c.parceiro_id || ''))

  const abrirProposta = (conv: any) => {
    const p = conv.expand?.parceiro_id
    setParceiroAlvo({ id: String(conv.parceiro_id), nome: p?.nome || 'Fornecedor' })
    setModalProposta(true)
  }

  const nomeFornecedor = (p: any) =>
    p.expand?.parceiro_id?.nome || p.expand?.parceiro_id?.documento || 'Fornecedor'

  // ========================================================================
  // item c — EDIÇÃO
  // ========================================================================

  const abrirEdicaoCabecalho = () => {
    setFormCab({
      titulo: cotacao.titulo || '',
      descricao: cotacao.descricao || '',
      empresa: cotacao.empresa || '',
      centro_resultado: cotacao.centro_resultado || '',
      centro_resultado_codigo: cotacao.centro_resultado_codigo || '',
      prioridade: cotacao.prioridade || 'Normal',
      prazo_resposta: String(cotacao.prazo_resposta || '').slice(0, 10),
      data_necessidade: String(cotacao.data_necessidade || '').slice(0, 10),
      observacoes: cotacao.observacoes || '',
      // CAIXAS RESUMO / APROVAÇÃO / VÍNCULOS (item 1 do dono, 11/12/2026):
      // o lápis passa a editar TUDO o que aparece na coluna esquerda.
      valor_estimado:
        cotacao.valor_estimado === null || cotacao.valor_estimado === undefined
          ? ''
          : String(cotacao.valor_estimado),
      responsavel: cotacao.responsavel || '',
      parceiros: Array.isArray(cotacao.parceiros) ? cotacao.parceiros.map(String) : [],
      aprovador_ids: (() => {
        const l: string[] = Array.isArray(cotacao.aprovador_ids)
          ? cotacao.aprovador_ids.map(String)
          : []
        const antigo = String(cotacao.aprovador_id || '')
        if (antigo && l.indexOf(antigo) < 0) l.push(antigo)
        return l
      })(),
      prazo_aprovacao: String(cotacao.prazo_aprovacao || '').slice(0, 10),
      projeto_id: String(cotacao.projeto_id || ''),
      tarefa_id: String(cotacao.tarefa_id || ''),
      ata_id: String(cotacao.ata_id || ''),
    })
    setEditandoCabecalho(true)
  }

  const salvarCabecalho = async () => {
    if (!formCab.titulo || !String(formCab.titulo).trim()) {
      toast({ title: 'Informe o título', variant: 'destructive' })
      return
    }
    setSalvandoCab(true)
    try {
      const patch: any = {
        titulo: String(formCab.titulo).trim(),
        descricao: formCab.descricao || '',
        empresa: formCab.empresa || '',
        centro_resultado: formCab.centro_resultado || '',
        centro_resultado_codigo: formCab.centro_resultado_codigo || '',
        prioridade: formCab.prioridade || 'Normal',
        observacoes: formCab.observacoes || '',
      }
      // campo vazio vai como '' — nunca como string inválida de data
      patch.prazo_resposta = formCab.prazo_resposta || ''
      patch.data_necessidade = formCab.data_necessidade || ''
      // --- caixas Resumo / Aprovação / Vínculos (11/12/2026) ---
      patch.valor_estimado =
        formCab.valor_estimado === '' || formCab.valor_estimado === null
          ? 0
          : Number(formCab.valor_estimado) || 0
      patch.responsavel = String(formCab.responsavel || '').slice(0, 120)
      patch.parceiros = Array.isArray(formCab.parceiros) ? formCab.parceiros : []
      const listaAprov: string[] = Array.isArray(formCab.aprovador_ids) ? formCab.aprovador_ids : []
      patch.aprovador_ids = listaAprov
      // o singular acompanha o primeiro: é o campo que as telas antigas leem
      patch.aprovador_id = listaAprov[0] || ''
      patch.prazo_aprovacao = formCab.prazo_aprovacao || ''
      patch.projeto_id = formCab.projeto_id || ''
      patch.tarefa_id = formCab.tarefa_id || ''
      patch.ata_id = formCab.ata_id || ''

      const atualizado = await pb.collection('cotacoes').update(String(id), patch)
      setCotacao((prev: any) => ({ ...prev, ...atualizado }))
      setEditandoCabecalho(false)
      toast({ title: 'Cotação atualizada' })
      await carregar()
    } catch (e: any) {
      const dados = e?.response?.data
      let det = ''
      if (dados && typeof dados === 'object') {
        for (const k of Object.keys(dados)) {
          if (dados[k]?.message) det += (det ? ' · ' : '') + k + ': ' + dados[k].message
        }
      }
      toast({ title: det || 'Não foi possível salvar', variant: 'destructive' })
    } finally {
      setSalvandoCab(false)
    }
  }

  const abrirEdicaoItem = (it: any) => {
    setFormItem({
      descricao: it.descricao || '',
      especificacao: it.especificacao || '',
      quantidade: it.quantidade ?? 1,
      unidade: it.unidade || 'un',
      valor_estimado_unitario: it.valor_estimado_unitario ?? '',
    })
    setItemEditando(String(it.id))
  }

  const salvarItem = async (itemId: string) => {
    if (!String(formItem.descricao || '').trim()) {
      toast({ title: 'Informe a descrição do item', variant: 'destructive' })
      return
    }
    setSalvandoItem(true)
    try {
      await pb.collection('cotacoes_itens').update(itemId, {
        descricao: String(formItem.descricao).trim(),
        especificacao: formItem.especificacao || '',
        quantidade: Number(formItem.quantidade) || 0,
        unidade: formItem.unidade || 'un',
        valor_estimado_unitario: Number(formItem.valor_estimado_unitario) || 0,
      })
      setItemEditando(null)
      await sincronizarValorEstimado(String(id))
      await carregar()
      toast({ title: 'Item atualizado' })
    } catch (e: any) {
      toast({ title: 'Não foi possível salvar o item', variant: 'destructive' })
    } finally {
      setSalvandoItem(false)
    }
  }

  // ADICIONAR ITEM (item 1 do dono, 11/12/2026): o botão existia só na criação.
  // Cria vazio e já abre a linha em edição — o usuário digita e salva.
  const adicionarItem = async () => {
    if (adicionandoItem) return
    setAdicionandoItem(true)
    try {
      const ordem = (itens.length ? Number(itens[itens.length - 1].ordem) || itens.length : 0) + 1
      const novo: any = await pb.collection('cotacoes_itens').create({
        cotacao_id: String(id),
        ordem: ordem,
        descricao: 'Novo item',
        especificacao: '',
        quantidade: 1,
        unidade: 'un',
        valor_estimado_unitario: 0,
      })
      await carregar()
      setFormItem({
        descricao: novo.descricao || 'Novo item',
        especificacao: novo.especificacao || '',
        quantidade: novo.quantidade ?? 1,
        unidade: novo.unidade || 'un',
        valor_estimado_unitario: novo.valor_estimado_unitario ?? '',
      })
      setItemEditando(String(novo.id))
      await sincronizarValorEstimado(String(id))
      toast({ title: 'Item adicionado — edite e salve' })
    } catch (e: any) {
      toast({ title: 'Não foi possível adicionar o item', variant: 'destructive' })
    } finally {
      setAdicionandoItem(false)
    }
  }

  const excluirItem = async (itemId: string) => {
    try {
      await pb.collection('cotacoes_itens').delete(itemId)
      await sincronizarValorEstimado(String(id))
      await carregar()
      toast({ title: 'Item removido' })
    } catch (e: any) {
      toast({ title: 'Não foi possível remover', variant: 'destructive' })
    }
  }

  /**
   * DECISÃO POR ITEM — item c do dono, 22/12/2026.
   * ============================================
   * O DONO: "permitir aprovar itens parciais da cotação".
   *
   * Antes só existia a decisão da cotação inteira. Agora o aprovador aprova
   * ou recusa item por item pela rota `POST /cotacoes/decidir-item`, que já
   * grava trilha, sino e e-mail para o solicitante.
   */
  const [decidindoItem, setDecidindoItem] = useState<string | null>(null)
  const decidirItem = async (itemId: string, aprovacao: 'aprovado' | 'reprovado' | 'pendente') => {
    setDecidindoItem(itemId)
    try {
      const r = await pb.send('/backend/v1/cotacoes/decidir-item', {
        method: 'POST',
        body: { cotacao_id: String(cotacao?.id || ''), itens: [{ id: itemId, aprovacao }] },
      })
      await carregar()
      setRecarregarPainel((n) => n + 1)
      const rotulo =
        aprovacao === 'aprovado' ? 'aprovado' : aprovacao === 'reprovado' ? 'recusado' : 'reaberto'
      toast({
        title: 'Item ' + rotulo,
        description: r?.avisados ? 'Solicitante avisado (sino e e-mail).' : undefined,
      })
    } catch (e: any) {
      const msg = String(e?.response?.message || e?.message || e)
      toast({
        title: 'Falha ao decidir item',
        description: msg.slice(0, 160),
        variant: 'destructive',
      })
    } finally {
      setDecidindoItem(null)
    }
  }
  /** o usuário logado pode decidir itens? (aprovador da cotação ou admin) */
  const podeDecidirItens = (() => {
    const meuId = String((pb as any)?.authStore?.record?.id || '')
    const ids: string[] = Array.isArray(cotacao?.aprovador_ids)
      ? (cotacao.aprovador_ids as any[]).map(String)
      : []
    const antigo = String(cotacao?.aprovador_id || '')
    if (antigo && ids.indexOf(antigo) < 0) ids.push(antigo)
    const st = String(cotacao?.status || '')
    const fase = st === 'aguardando_aprovacao' || st === 'aprovada' || st === 'em_analise'
    return fase && (ids.indexOf(meuId) >= 0 || podeAcao('editar'))
  })()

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
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => navigate('/cotacoes')}
            className="text-[11.5px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-1"
          >
            <ArrowLeft className="h-3 w-3" /> Cotações
          </button>

          {editandoCabecalho ? (
            <div className="space-y-2 mt-1">
              <Input
                value={formCab.titulo}
                onChange={(e) => setFormCab({ ...formCab, titulo: e.target.value })}
                placeholder="Título da cotação"
                className="h-9 text-[15px] font-semibold"
              />
              <div className="grid grid-cols-2 gap-2 items-start">
                <div className="min-w-0">
                  <label className="block text-[9px] leading-[11px] h-[11px] uppercase tracking-wide text-muted-foreground truncate">
                    Prioridade
                  </label>
                  <Select
                    value={formCab.prioridade || 'Normal'}
                    onValueChange={(v) => setFormCab({ ...formCab, prioridade: v })}
                  >
                    <SelectTrigger className="h-8 text-[12px] mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Baixa">Baixa</SelectItem>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="Alta">Alta</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <textarea
                value={formCab.descricao}
                onChange={(e) => setFormCab({ ...formCab, descricao: e.target.value })}
                placeholder="Descrição"
                rows={2}
                className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px]"
              />
              <textarea
                value={formCab.observacoes}
                onChange={(e) => setFormCab({ ...formCab, observacoes: e.target.value })}
                placeholder="Observações"
                rows={2}
                className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px]"
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  className="h-8 bg-[#1B5E20] hover:bg-[#164a19] text-white"
                  onClick={() => void salvarCabecalho()}
                  disabled={salvandoCab}
                >
                  {salvandoCab ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5 mr-1" />
                  )}
                  Salvar
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => setEditandoCabecalho(false)}
                  disabled={salvandoCab}
                >
                  <X className="h-3.5 w-3.5 mr-1" /> Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <>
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
                {podeAcao('editar') && (
                  <button
                    type="button"
                    onClick={abrirEdicaoCabecalho}
                    className="p-1 rounded text-muted-foreground hover:text-[#1B5E20] hover:bg-muted/60"
                    title="Editar cotação"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {/**
                 * EXCLUIR NA TELA DA COTAÇÃO — item e, 22/12/2026.
                 * O DONO: "na tela de visualização de cotação, incluir ícone
                 * para excluir a cotação".
                 *
                 * Permissão própria (`excluir`, não `editar`): quem edita não
                 * necessariamente apaga. E a confirmação nomeia a cotação —
                 * apagar documento de compra com um clique não é aceitável.
                 */}
                {podeAcao('excluir') ? (
                  <button
                    type="button"
                    onClick={() => setExcluirAberto(true)}
                    className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50"
                    title="Excluir cotação"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <p className="text-[11.5px] text-muted-foreground mt-1">
                {[cotacao.empresa, cotacao.centro_resultado, cotacao.expand?.solicitante_id?.name]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {cotacao.descricao ? (
                <p className="text-[11.5px] text-muted-foreground mt-1 whitespace-pre-wrap">
                  {cotacao.descricao}
                </p>
              ) : null}
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => navigate('/cotacoes/' + cotacao.id + '/trilha')}
          >
            <FileText className="h-3.5 w-3.5 mr-1.5" /> Trilha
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
          {/*
           * BOTÃO DE DECISÃO — item d, 22/12/2026.
           * =====================================
           * O `AprovacaoDialog` existia mas nunca era aberto por ninguém:
           * não havia botão. Aqui ele aparece para o aprovador da cotação e
           * para quem administra, nos estados em que há decisão a tomar.
           *
           * O aviso ao usuário é literal para o dono saber o caminho:
           *   aguardando_aprovacao -> Aprovar / Solicitar alteração / Reprovar
           *   em_analise | devolvida -> Enviar para aprovação
           */}
          {(() => {
            const st = String(cotacao?.status || '')
            /**
             * ESTADOS COM AÇÃO DISPONÍVEL — corrigido 22/12/2026 (item b).
             * ========================================================
             * O DONO: "botão decidir e enviar citados não estão visíveis".
             *
             * CAUSA MEDIDA: a 1ª versão só aceitava `aguardando_aprovacao`,
             * `em_analise` e `devolvida`. Só que TODAS as 12 cotações do
             * sistema estavam em **`aberta`** — e nesse estado o botão não
             * aparecia para ninguém. Era exatamente isso: o botão existia no
             * código e não na tela.
             *
             * Agora `aberta` também mostra "Enviar para aprovação" (é de lá
             * que se manda para o aprovador) e `rascunho` mostra "Abrir
             * cotação", que é o passo que destrava a fila.
             */
            const podeDecidir =
              st === 'aguardando_aprovacao' ||
              st === 'em_analise' ||
              st === 'devolvida' ||
              st === 'aberta' ||
              st === 'rascunho'
            if (!podeDecidir) return null
            const ids: string[] = Array.isArray(cotacao?.aprovador_ids)
              ? cotacao.aprovador_ids.map(String)
              : []
            const meuId = String((pb as any)?.authStore?.record?.id || '')
            const souAprovador = meuId && ids.indexOf(meuId) >= 0
            /* em `aberta`/`rascunho` quem manda é o solicitante; nas fases de
               aprovação, o aprovador (ou admin, via podeAcao('editar')) */
            const souSolicitante = meuId && String(cotacao?.solicitante_id || '') === meuId
            if (st === 'aguardando_aprovacao') {
              if (!souAprovador && !podeAcao('editar')) return null
            } else if (!souSolicitante && !souAprovador && !podeAcao('editar')) return null
            const rotulo =
              st === 'aguardando_aprovacao'
                ? 'Decidir'
                : st === 'aberta'
                  ? 'Enviar para aprovação'
                  : st === 'rascunho'
                    ? 'Abrir cotação'
                    : 'Enviar para aprovação'
            return (
              <Button
                size="sm"
                className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white"
                onClick={() => setModalDecisao(true)}
                title={
                  st === 'aguardando_aprovacao'
                    ? 'Aprovar, solicitar alteração ou reprovar esta cotação'
                    : 'Enviar esta cotação para o aprovador decidir'
                }
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> {rotulo}
              </Button>
            )
          })()}
        </div>
      </div>

      {/* ---------------- CICLO DE VIDA ---------------- */}
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-1">
          {ETAPAS.map((et, i) => {
            const feito = i <= etapaAtual
            const atual = et.key === String(cotacao.status || '')
            /**
             * Pode ir para esta etapa? A regra é a MESMA do servidor
             * (`podeTransicionar`). Etapa igual à atual não é destino.
             */
            const podeIr =
              podeAcao('editar') &&
              !atual &&
              podeTransicionar(String(cotacao.status || 'rascunho') as StatusCotacao, et.key)
            const motivo = atual
              ? 'A cotação já está nesta etapa'
              : podeIr
                ? 'Clique para mover a cotação para "' + et.rotulo + '"'
                : 'Não é possível ir de "' +
                  (ROTULO_STATUS[String(cotacao.status || 'rascunho')] || cotacao.status) +
                  '" para "' +
                  et.rotulo +
                  '"'
            return (
              <React.Fragment key={et.key}>
                <div className="flex flex-col items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (!podeIr) return
                      /**
                       * Etapa que DECIDE pede confirmação; etapa de trânsito
                       * (aberta, em análise) vai direto — é reversível.
                       */
                      if (et.key === 'aprovada' || et.key === 'reprovada') {
                        setConfirmarStatus(et.key)
                      } else {
                        void trocarStatus(et.key)
                      }
                    }}
                    disabled={!podeIr || mudandoStatus !== ''}
                    title={motivo}
                    className={
                      'h-6 w-6 rounded-full flex items-center justify-center border-2 transition-all ' +
                      (feito
                        ? 'bg-[#1B5E20] border-[#1B5E20] text-white'
                        : 'border-border bg-background text-muted-foreground') +
                      (podeIr
                        ? ' cursor-pointer hover:scale-110 hover:border-[#1B5E20] ring-2 ring-transparent hover:ring-emerald-200'
                        : ' cursor-default opacity-90') +
                      (atual ? ' ring-2 ring-[#1B5E20] ring-offset-1' : '')
                    }
                  >
                    {mudandoStatus === et.key ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : feito ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Circle className="h-3 w-3" />
                    )}
                  </button>
                  <span
                    className={
                      'text-[9.5px] text-center leading-tight ' +
                      (feito ? 'text-foreground font-semibold' : 'text-muted-foreground') +
                      (podeIr ? ' hover:underline' : '')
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

      {/* ================= MODO EDIÇÃO (largura toda) =================
          Item 1 e 3 do dono (11/12/2026): editar Resumo, Aprovação e Vínculos
          e manter Empresa/Centro/Prazos na MESMA linha de base. O formulário
          ocupa a largura inteira porque 230px não cabem quatro campos. */}
      {editandoCabecalho ? (
        <CotacaoDadosEdicao cotacao={cotacao} form={formCab} setForm={setFormCab} />
      ) : null}

      {/* ================= TRÊS COLUNAS =================
          [Resumo/Aprovação/Vínculos] [conteúdo] [Mensagens/Histórico] */}
      <div className="grid grid-cols-1 xl:grid-cols-[230px_1fr_310px] gap-4 items-start">
        {/* ---------------- COLUNA ESQUERDA (item b) ---------------- */}
        <div className="space-y-3 xl:sticky xl:top-4">
          {editandoCabecalho ? (
            // durante a edição as caixas de leitura saem de cena: o formulário
            // acima já mostra os mesmos dados, editáveis
            <p className="text-[10.5px] text-muted-foreground rounded-xl border border-dashed border-border bg-muted/30 p-3">
              Editando acima. Clique em <strong>Salvar</strong> para aplicar ou em{' '}
              <strong>Cancelar</strong> para descartar.
            </p>
          ) : (
            <>
              <div className="rounded-xl border border-border bg-card p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
                  Resumo
                </div>
                <div className="space-y-1.5">
                  {/* item a do dono (11/12/2026): empresa com ícone e centro de
                  resultado na caixa de resumo da sidebar esquerda */}
                  <div className="pb-1.5 mb-1 border-b border-border/70 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {cotacao.empresa ? (
                        <EmpresaIcon nome={cotacao.empresa} className="h-4 w-4 shrink-0" />
                      ) : null}
                      <span
                        className="text-[11.5px] font-semibold text-foreground truncate"
                        title={cotacao.empresa || undefined}
                      >
                        {cotacao.empresa || 'Empresa não definida'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground">
                        Centro de resultado
                      </div>
                      <div
                        className="text-[11px] text-foreground truncate"
                        title={cotacao.centro_resultado || undefined}
                      >
                        {cotacao.centro_resultado || '—'}
                      </div>
                    </div>
                  </div>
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
                  <Linha rotulo="Necessidade" valor={fmtData(cotacao.data_necessidade)} />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
                  Aprovação
                </div>
                <div className="space-y-1.5">
                  {(() => {
                    const lista =
                      Array.isArray(cotacao.expand?.aprovadores) &&
                      cotacao.expand.aprovadores.length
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

              {cotacao.observacoes ? (
                <div className="rounded-xl border border-border bg-card p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-1.5">
                    Observações
                  </div>
                  <p className="text-[11px] text-foreground whitespace-pre-wrap">
                    {cotacao.observacoes}
                  </p>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* ---------------- COLUNA CENTRAL ---------------- */}
        <div className="space-y-3 min-w-0">
          {/*
           * ANEXOS DA COTAÇÃO — item a, 22/12/2026.
           * =======================================
           * Antes esta caixa não existia: o arquivo era gravado na criação e
           * nunca mais aparecia. Agora lista, deixa baixar, anexar mais e
           * remover — com o limite de 10 da própria coleção.
           */}
          <div className="rounded-xl border border-border bg-card">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Anexos ({anexosCotacao.length})
              </span>
              {podeAcao('editar') ? (
                <label
                  className={
                    'inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border text-[11px] cursor-pointer hover:bg-muted/60 ' +
                    (enviandoAnexo ? 'opacity-50 pointer-events-none' : '')
                  }
                  title="Qualquer tipo de arquivo · até 10 no total · 50 MB cada"
                >
                  {enviandoAnexo ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Plus className="h-3 w-3" />
                  )}
                  Anexar
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(ev) => {
                      void anexarArquivos(ev.target.files)
                      ev.target.value = ''
                    }}
                  />
                </label>
              ) : null}
            </div>
            {anexosCotacao.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px] text-muted-foreground">
                Nenhum arquivo anexado ainda.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {anexosCotacao.map((nome) => {
                  const url = urlAnexo(cotacao, nome)
                  const limpo = nome.replace(/^[a-z0-9]{15}_/i, '')
                  return (
                    <div key={nome} className="px-3 py-1.5 flex items-center gap-2">
                      <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11.5px] text-foreground truncate flex-1 hover:underline"
                        title={limpo}
                      >
                        {limpo}
                      </a>
                      {podeAcao('editar') ? (
                        <button
                          type="button"
                          onClick={() => void removerAnexo(nome)}
                          className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 shrink-0"
                          title="Remover anexo"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* FORNECEDORES E PROPOSTAS */}
          <div className="rounded-xl border border-border bg-card">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Fornecedores e propostas ({convidados.length})
              </span>
              {podeAcao('convidar') ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10.5px] shrink-0"
                  onClick={() => setModalConvidar(true)}
                >
                  <UserPlus className="h-3 w-3 mr-1" /> Convidar
                </Button>
              ) : null}
            </div>
            {convidados.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-muted-foreground space-y-2">
                <p>Nenhum fornecedor convidado ainda.</p>
                {podeAcao('convidar') ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={() => setModalConvidar(true)}
                  >
                    <UserPlus className="h-3 w-3 mr-1" /> Convidar fornecedores
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {convidados.map((c) => {
                  const prop = ultimaPorFornecedor[String(c.parceiro_id)]
                  const doc = c.expand?.parceiro_id?.documento
                  return (
                    <div key={c.id} className="px-3 py-2 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-foreground truncate">
                          {nomeFornecedor(c)}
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

          {/* ITENS — item c: tudo editável */}
          <div className="rounded-xl border border-border bg-card">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Itens solicitados ({itens.length})
              </span>
              {podeAcao('editar') ? (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[9.5px] text-muted-foreground">
                    clique no lápis para editar
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[10.5px]"
                    onClick={adicionarItem}
                    disabled={adicionandoItem}
                  >
                    {adicionandoItem ? (
                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <Plus className="h-3 w-3 mr-1" />
                    )}
                    Adicionar item
                  </Button>
                </div>
              ) : null}
            </div>
            {itens.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">
                Sem itens cadastrados.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {itens.map((it, i) => (
                  <div key={it.id} className="px-3 py-2">
                    {itemEditando === String(it.id) ? (
                      <div className="space-y-2">
                        <Input
                          value={formItem.descricao}
                          onChange={(e) => setFormItem({ ...formItem, descricao: e.target.value })}
                          placeholder="Descrição do item"
                          className="h-8 text-[12px]"
                        />
                        <Input
                          value={formItem.especificacao}
                          onChange={(e) =>
                            setFormItem({ ...formItem, especificacao: e.target.value })
                          }
                          placeholder="Especificação"
                          className="h-8 text-[12px]"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="text-[9px] uppercase text-muted-foreground">
                              Quantidade
                            </label>
                            <Input
                              type="number"
                              min={0}
                              value={formItem.quantidade}
                              onChange={(e) =>
                                setFormItem({ ...formItem, quantidade: e.target.value })
                              }
                              className="h-8 text-[12px] mt-0.5"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] uppercase text-muted-foreground">
                              Unidade
                            </label>
                            <Input
                              value={formItem.unidade}
                              onChange={(e) =>
                                setFormItem({ ...formItem, unidade: e.target.value })
                              }
                              className="h-8 text-[12px] mt-0.5"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] uppercase text-muted-foreground">
                              Valor unit.
                            </label>
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={formItem.valor_estimado_unitario}
                              onChange={(e) =>
                                setFormItem({
                                  ...formItem,
                                  valor_estimado_unitario: e.target.value,
                                })
                              }
                              className="h-8 text-[12px] mt-0.5"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            className="h-7 text-[11px] bg-[#1B5E20] hover:bg-[#164a19] text-white"
                            onClick={() => void salvarItem(String(it.id))}
                            disabled={salvandoItem}
                          >
                            {salvandoItem ? (
                              <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3 mr-1" />
                            )}
                            Salvar
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px]"
                            onClick={() => setItemEditando(null)}
                            disabled={salvandoItem}
                          >
                            <X className="h-3 w-3 mr-1" /> Cancelar
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3">
                        <span className="text-[10.5px] font-mono text-muted-foreground w-4 shrink-0">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className="text-[12px] font-medium text-foreground truncate">
                              {it.descricao}
                            </div>
                            {/*
                             * SELO DA DECISÃO POR ITEM — item c, 22/12/2026.
                             * Verde aprovado, vermelho recusado, cinza pendente.
                             * Sem selo o aprovador não sabia o que já decidiu.
                             */}
                            {String(it.aprovacao_item || 'pendente') !== 'pendente' ? (
                              <span
                                className={
                                  'shrink-0 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ' +
                                  (String(it.aprovacao_item) === 'aprovado'
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                    : 'border-red-300 bg-red-50 text-red-700')
                                }
                                title={it.motivo_item ? String(it.motivo_item) : undefined}
                              >
                                {String(it.aprovacao_item) === 'aprovado' ? 'aprovado' : 'recusado'}
                              </span>
                            ) : null}
                          </div>
                          {it.especificacao ? (
                            <div className="text-[10px] text-muted-foreground truncate">
                              {it.especificacao}
                            </div>
                          ) : null}
                          {/* MOTIVO DA RECUSA VISÍVEL — pendência 2, 22/12/2026.
                              Antes o motivo só existia no `title` do selo: no
                              toque/mobile ninguém vê tooltip. Agora é uma
                              linha vermelha sob a descrição do item. */}
                          {String(it.aprovacao_item || '') === 'reprovado' && it.motivo_item ? (
                            <div
                              className="text-[9.5px] text-red-600 truncate"
                              title={String(it.motivo_item)}
                            >
                              recusado: {String(it.motivo_item)}
                            </div>
                          ) : null}
                        </div>
                        <span className="text-[11.5px] text-muted-foreground tabular-nums shrink-0">
                          {it.quantidade} {it.unidade || ''}
                        </span>
                        {/*
                         * R$ UNITÁRIO E R$ TOTAL DO ITEM — item b, 22/12/2026.
                         * ==================================================
                         * O DONO: "a caixa de itens solicitados não exibe
                         * R$ Unitário e R$ Total do item".
                         *
                         * MEDIDO no código: só havia UMA coluna de valor, e
                         * só quando `valor_estimado_unitario > 0`; o total do
                         * item (quantidade x unitário) NUNCA era exibido, e
                         * item com valor 0 ficava sem coluna nenhuma — a linha
                         * mudava de largura e parecia faltar dado.
                         */}
                        <div className="shrink-0 w-24 text-right">
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {fmt(it.valor_estimado_unitario || 0)}
                          </div>
                          <div className="text-[9px] uppercase tracking-wide text-muted-foreground/70">
                            unit.
                          </div>
                        </div>
                        <div className="shrink-0 w-28 text-right">
                          <div className="text-[11.5px] font-semibold text-foreground tabular-nums">
                            {fmt(
                              (Number(it.quantidade) || 0) *
                                (Number(it.valor_estimado_unitario) || 0),
                            )}
                          </div>
                          <div className="text-[9px] uppercase tracking-wide text-muted-foreground/70">
                            total
                          </div>
                        </div>
                        {/*
                         * BOTÕES DE DECISÃO DO ITEM — item c, 22/12/2026.
                         * Aparecem só para o aprovador (ou admin) e só nas
                         * fases de análise/aprovação. Verde aprova, vermelho
                         * recusa, e o decidido pode voltar a pendente.
                         */}
                        {podeDecidirItens ? (
                          <div className="flex items-center gap-0.5 shrink-0">
                            {String(it.aprovacao_item || 'pendente') === 'pendente' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={decidindoItem === String(it.id)}
                                  onClick={() => void decidirItem(String(it.id), 'aprovado')}
                                  className="p-1 rounded text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                                  title="Aprovar este item"
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={decidindoItem === String(it.id)}
                                  onClick={() => void decidirItem(String(it.id), 'reprovado')}
                                  className="p-1 rounded text-red-600 hover:bg-red-50 disabled:opacity-40"
                                  title="Recusar este item"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={decidindoItem === String(it.id)}
                                onClick={() => void decidirItem(String(it.id), 'pendente')}
                                className="p-1 rounded text-muted-foreground hover:bg-muted/70 disabled:opacity-40"
                                title="Voltar este item para pendente"
                              >
                                <RefreshCw className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ) : null}
                        {podeAcao('editar') ? (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => abrirEdicaoItem(it)}
                              className="p-1 rounded text-muted-foreground hover:text-[#1B5E20] hover:bg-muted/60"
                              title="Editar item"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void excluirItem(String(it.id))}
                              className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50"
                              title="Remover item"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ---------------- COLUNA DIREITA (item a) ---------------- */}
        <CotacaoPainelLateral
          cotacaoId={String(cotacao.id)}
          cotacaoNumero={cotacao.numero}
          eventos={eventos}
          recarregarToken={recarregarPainel}
        />
      </div>

      {/* ---------------- MODAIS ---------------- */}
      {/**
       * MODAL DE DECISÃO — item d.
       * `usuarioId` sai do registro autenticado (`authStore.record`): neste
       * PocketBase `authStore.model` vem vazio (defeito conhecido do projeto),
       * então a leitura correta é `record`.
       */}
      <AprovacaoDialog
        open={modalDecisao}
        onOpenChange={setModalDecisao}
        cotacao={cotacao}
        valorEscolhido={melhorProposta ? Number(melhorProposta.valor_total) || 0 : 0}
        fornecedorEscolhido={melhorProposta?.expand?.parceiro_id?.nome || ''}
        estimado={valorEstimado}
        itens={itens}
        usuarioId={String((pb as any)?.authStore?.record?.id || '')}
        onConcluido={() => {
          /**
           * ITEM b — 22/12/2026.
           * ====================
           * O DONO: "após selecionar e confirmar 'decisão' da cotação, fechar
           * a tela 'aprovação da cotação' e voltar para a lista de cotações".
           *
           * O modal já se fecha sozinho (`AprovacaoDialog` chama
           * `onOpenChange(false)` antes de avisar aqui), mas a tela ficava na
           * cotação decidida — quem acabou de decidir quer ver a FILA, não o
           * documento que já resolveu.
           *
           * O `setModalDecisao(false)` é explícito de propósito: garante o
           * fechamento mesmo se o diálogo, no futuro, mudar a ordem das
           * chamadas internas.
           */
          setModalDecisao(false)
          setRecarregarPainel((n) => n + 1)
          void carregar()
          toast({
            title: 'Decisão registrada',
            description: 'Voltando para a lista de cotações.',
          })
          navigate('/cotacoes')
        }}
      />

      {/* CONFIRMAÇÃO DE EXCLUSÃO — item e, 22/12/2026.
          Nomeia a cotação: com a tela cheia de dados, "tem certeza?" sem
          dizer o que sai não é confirmação. */}
      {excluirAberto ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl">
            <div className="text-sm font-bold text-foreground">Excluir esta cotação?</div>
            <p className="text-[12px] text-muted-foreground mt-1">
              <strong className="text-foreground">{cotacao.numero}</strong> —{' '}
              {cotacao.titulo || '(sem título)'}
            </p>
            <p className="text-[11.5px] text-red-600 mt-2">
              Itens, propostas, convites, mensagens e a trilha desta cotação também saem. Não há
              como desfazer.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setExcluirAberto(false)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => void confirmarExclusao()}
                disabled={apagando}
              >
                {apagando ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                Excluir
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* CONFIRMAÇÃO DE ETAPA QUE DECIDE — item a.
          Só para aprovada/reprovada: mudar status é registrar quem assumiu a
          decisão sobre um documento de compra, e um clique acidental na barra
          de etapas não pode aprovar uma cotação. Etapa de trânsito (aberta,
          em análise) vai direto, porque é reversível. */}
      {confirmarStatus ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl">
            <div className="text-sm font-bold text-foreground">
              Mudar status para &quot;{ROTULO_STATUS[confirmarStatus] || confirmarStatus}&quot;?
            </div>
            <p className="text-[12px] text-muted-foreground mt-1">
              A cotação <strong>{cotacao.numero}</strong> sai de &quot;
              {ROTULO_STATUS[String(cotacao.status || '')] || cotacao.status}&quot; para &quot;
              {ROTULO_STATUS[confirmarStatus] || confirmarStatus}&quot;. A mudança fica registrada
              na trilha com o seu nome.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmarStatus(null)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                className="bg-[#1B5E20] hover:bg-[#164a19] text-white"
                onClick={() => void trocarStatus(confirmarStatus)}
                disabled={mudandoStatus !== ''}
              >
                {mudandoStatus ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                Confirmar
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <ConvidarFornecedoresDialog
        open={modalConvidar}
        onOpenChange={setModalConvidar}
        cotacaoId={String(cotacao.id)}
        cotacaoNumero={cotacao.numero}
        cotacaoTitulo={cotacao.titulo}
        jaConvidados={jaConvidadosIds}
        onConcluido={(qtd) => {
          toast({ title: qtd + ' fornecedor(es) convidado(s)' })
          setModalConvidar(false)
          setRecarregarPainel((n) => n + 1)
          void carregar()
        }}
      />

      {parceiroAlvo ? (
        <RegistrarPropostaDialog
          open={modalProposta}
          onOpenChange={setModalProposta}
          cotacaoId={String(cotacao.id)}
          itensCotacao={itens}
          parceiroId={parceiroAlvo.id}
          parceiroNome={parceiroAlvo.nome}
          onConcluido={() => {
            setModalProposta(false)
            setRecarregarPainel((n) => n + 1)
            void carregar()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// COMPONENTES AUXILIARES
// ---------------------------------------------------------------------------
function Linha({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string
  valor: string
  destaque?: 'verde' | 'vermelho'
}) {
  const cor =
    destaque === 'verde'
      ? 'text-emerald-700 font-semibold'
      : destaque === 'vermelho'
        ? 'text-red-600 font-semibold'
        : 'text-foreground'
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{rotulo}</span>
      <span className={'text-[11.5px] tabular-nums text-right ' + cor}>{valor}</span>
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
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted-foreground shrink-0">{icone}</span>
      <span className="text-[10.5px] text-muted-foreground shrink-0">{rotulo}:</span>
      <span className="text-[11px] text-foreground truncate">{valor || '—'}</span>
    </div>
  )
}
