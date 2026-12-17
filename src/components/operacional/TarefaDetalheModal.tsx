import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Pencil,
  Share2,
  MoreHorizontal,
  Trash2,
  Calendar,
  Repeat,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Check,
  Circle,
  Clock,
  Flag,
  Link2,
  MessageSquare,
  Paperclip,
  Send,
  Plus,
  History,
  ExternalLink,
  Download,
  SlidersHorizontal,
  Image as ImageIcon,
  Video as VideoIcon,
  FileText,
  Upload,
  X,
  AlertTriangle,
  Loader2,
  FolderGit2,
  Milestone,
  ScrollText,
  Activity,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { limparTextoResponsavel, obterIniciaisResponsavel } from '@/lib/responsavel-utils'
import { StatusTarefasDialog } from '@/components/operacional/StatusTarefasDialog'

interface Props {
  detalhe: any
  onClose: () => void
  onEditar: (tarefa: any) => void
  onCompartilhar: (tarefa: any) => void
  onExcluir: (tarefa: any) => void
  onMover?: (tarefa: any, novoStatus: string) => Promise<void>
  onVincularProjeto?: (tarefa: any) => void
  onDesvincularProjeto?: (tarefa: any) => void
  novoChat?: string
  setNovoChat?: (v: string) => void
  chatAnexos?: File[]
  setChatAnexos?: (f: File[]) => void
  enviarChat?: () => Promise<void>
  onSubtarefasAtualizadas?: (t: any) => void
  chatMsgs?: any[]
  chatErro?: string
  // item 4: recarrega o chat depois de editar/apagar (ação do admin)
  aoAtualizarChat?: () => void
  chatTexto?: string
  setChatTexto?: (v: string) => void
  aoDigitarChat?: (v: string) => void
  mencoesAbertas?: boolean
  usuariosFiltrados?: any[]
  mencoesIndice?: number
  setMencoesIndice?: (v: number) => void
  inserirMencao?: (u: any) => void
  setMencoesAbertas?: (v: boolean) => void
  enviandoChat?: boolean
  onEnviarChat?: () => void
  onAnexo?: (f: File) => void
}

const ETAPAS = [
  { key: 'triagem', label: 'Triagem', short: 'Triagem' },
  { key: 'a_fazer', label: 'A Fazer', short: 'A Fazer' },
  { key: 'em_andamento', label: 'Em Andamento', short: 'Andamento' },
  { key: 'bloqueado', label: 'Bloqueado', short: 'Bloqueado' },
  { key: 'concluido', label: 'Concluído', short: 'Concluído' },
]

function getIniciais(nome?: string): string {
  return obterIniciaisResponsavel(nome)
}

function fmtDataCurta(d?: string): string {
  if (!d) return '—'
  const s = String(d).slice(0, 10)
  const p = s.split('-')
  if (p.length !== 3) return '—'
  return p[2] + '/' + p[1]
}

/**
 * PRAZO COM DATA E HORA — 08/12/2026
 * ==================================
 * Mostra "dd/mm/aaaa HH:mm" quando existe horário gravado de verdade.
 * Meia-noite UTC é convenção de "dia inteiro", não hora marcada — nesse caso
 * mostra só a data (senão apareceria "21:00 do dia anterior" por fuso).
 */
function fmtDataHora(d?: string): string {
  if (!d) return '—'
  const bruto = String(d)
  const dOnly = bruto.slice(0, 10).split('-')
  const dataBR = dOnly.length === 3 ? `${dOnly[2]}/${dOnly[1]}/${dOnly[0]}` : bruto
  const somenteData = bruto.length === 10 || /[T ]00:00(:00)?(\.0+)?Z?$/.test(bruto)
  if (somenteData) return dataBR
  const dt = new Date(bruto.includes('T') ? bruto : bruto.replace(' ', 'T'))
  if (isNaN(dt.getTime())) return dataBR
  const p = (n: number) => String(n).padStart(2, '0')
  return dataBR + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes())
}

function fmtDataCompleta(d?: string): string {
  if (!d) return 'Sem prazo'
  const s = String(d).slice(0, 10)
  const p = s.split('-')
  if (p.length !== 3) return 'Sem prazo'
  return p[2] + '/' + p[1] + '/' + p[0]
}

export function TarefaDetalheModal({
  detalhe,
  onClose,
  onEditar,
  onCompartilhar,
  onExcluir,
  onMover,
  onVincularProjeto,
  onDesvincularProjeto,
  novoChat,
  setNovoChat,
  chatAnexos,
  setChatAnexos,
  enviarChat,
  onSubtarefasAtualizadas,
  chatMsgs = [],
  chatErro = '',
  aoAtualizarChat,
  chatTexto = '',
  setChatTexto,
  aoDigitarChat,
  mencoesAbertas = false,
  usuariosFiltrados = [],
  mencoesIndice = 0,
  setMencoesIndice,
  inserirMencao,
  setMencoesAbertas,
  enviandoChat = false,
  onEnviarChat,
  onAnexo,
}: Props) {
  const navigate = useNavigate()
  const { toast } = useToast()
  // ==========================================================================
  // 23/11/2026 — ITEM 2a DO DONO: "app está exibindo tag 'parceiro vinculado'
  // ... mesmo em existir na tarefa".
  //
  // ACHADO: `tarefas.parceiros` é campo JSON (array de IDs) e o backend NÃO
  // consegue fazer `expand` nele — `expand.parceiros` volta **null** mesmo
  // com a tarefa tendo 2 IDs (medido: Aruá com ["cxoarnd7blxuu02",
  // "kc6calrb86olh4h"] e expand null). Sem nome, o código caía no rótulo
  // genérico "Parceiro vinculado".
  //
  // CORREÇÃO: buscar os nomes direto na coleção `parceiros` pelos IDs.
  // Os hooks ficam AQUI no topo do componente — declarados depois do
  // `if (!detalhe) return null` eles seriam condicionais (lint derrubou).
  // ==========================================================================
  const [nomesParceiros, setNomesParceiros] = useState<Record<string, string>>({})
  // EVOLUÇÃO (23/11/2026) — estado do rail de fluxo. Declarado no TOPO junto
  // dos demais hooks: depois do `if (!detalhe) return null` seria condicional.
  const [alterandoEtapa, setAlterandoEtapa] = useState(false)
  const [avisoConclusao, setAvisoConclusao] = useState('')
  // FASE 4 — aba da sidebar e trilha de auditoria
  const [abaSidebar, setAbaSidebar] = useState<'mensagens' | 'historico'>('mensagens')
  const [eventosTrilha, setEventosTrilha] = useState<any[]>([])
  const [carregandoTrilha, setCarregandoTrilha] = useState(false)
  const [retencaoDias, setRetencaoDias] = useState<number>(365)
  const [totalEventos, setTotalEventos] = useState(0)

  // ==========================================================================
  // FASE 4 — CARREGAR A TRILHA (somente leitura, paginação de 50)
  //
  // O efeito vive AQUI, no topo, junto dos outros hooks. Depois do
  // `if (!detalhe) return null` seria condicional e o lint derrubaria o build
  // (já aconteceu duas vezes nesta tela).
  //
  // A retenção é LIDA de `tarefas_config` — nunca fixa em código.
  // ==========================================================================
  const idTarefaTrilha = detalhe?.id || ''
  useEffect(() => {
    if (abaSidebar !== 'historico' || !idTarefaTrilha) return
    let cancelado = false
    const carregar = async () => {
      setCarregandoTrilha(true)
      try {
        const r = await pb.collection('tarefas_eventos').getList(1, 50, {
          filter: 'tarefa_id = "' + idTarefaTrilha + '"',
          sort: '-created',
        })
        if (!cancelado) {
          setEventosTrilha(r.items || [])
          setTotalEventos(r.totalItems || 0)
        }
      } catch (_e) {
        if (!cancelado) setEventosTrilha([])
      } finally {
        if (!cancelado) setCarregandoTrilha(false)
      }
      try {
        const cfg = await pb
          .collection('tarefas_config')
          .getFirstListItem('chave = "retencao_eventos_dias"')
        const v = Number((cfg as any)?.valor)
        if (!cancelado && isFinite(v) && v > 0) setRetencaoDias(v)
      } catch (_e) {
        /* mantém 365 */
      }
    }
    void carregar()
    return () => {
      cancelado = true
    }
  }, [abaSidebar, idTarefaTrilha])
  // FASE 3: estado do entregável (checklist) e das evidências
  const [entregavelLocal, setEntregavelLocal] = useState<any>(null)
  const [salvandoRequisito, setSalvandoRequisito] = useState(false)
  const [enviandoEvidencia, setEnviandoEvidencia] = useState(false)
  // FASE 5: aviso de reinício ao criar nova versão do entregável
  const [avisoReinicio, setAvisoReinicio] = useState(false)
  // PENDÊNCIA 2: confirmação de exclusão citando o nome da tarefa
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)
  // ITEM 2b1 — popover de parceiro/contato e seleção múltipla
  const [popoverParceiro, setPopoverParceiro] = useState(false)
  const [parceirosSelecionados, setParceirosSelecionados] = useState<string[]>([])
  // ITEM 2a/2b — listas para os dropdowns de empresa e responsável
  const [empresasDisponiveis, setEmpresasDisponiveis] = useState<string[]>([])
  // ITEM 2a — dropdown da empresa (ícone + nome por item)
  const [dropdownEmpresa, setDropdownEmpresa] = useState(false)

  // fecha o dropdown da empresa ao clicar fora dele
  useEffect(() => {
    if (!dropdownEmpresa) return
    const fechar = (ev: MouseEvent) => {
      const alvo = ev.target as HTMLElement
      if (!alvo.closest('[data-dropdown-empresa]')) setDropdownEmpresa(false)
    }
    document.addEventListener('mousedown', fechar)
    return () => document.removeEventListener('mousedown', fechar)
  }, [dropdownEmpresa])
  const [usuariosDisponiveis, setUsuariosDisponiveis] = useState<any[]>([])
  // ITEM 2a — parceiros/contatos cadastrados, como fonte de menção no chat.
  // O mecanismo de "@" já existe para usuários (props `usuariosFiltrados`);
  // aqui somamos os PARCEIROS, que é o que o dono pediu ("listar parceiros /
  // contatos cadastrados para serem vinculados e notificados").
  const [parceirosMencao, setParceirosMencao] = useState<any[]>([])
  const [menuMencaoAberto, setMenuMencaoAberto] = useState(false)
  const [filtroMencao, setFiltroMencao] = useState('')
  const [indiceMencao, setIndiceMencao] = useState(0)

  // carrega os parceiros uma vez, quando a aba Mensagens está ativa
  /**
   * SÓ CADASTRO MANUAL — TASK a, 13/12/2026
   * ======================================
   * O DONO: "parceiros na tela 'tarefas' ... deve listar somente os
   * cadastrados manualmente no app".
   *
   * DEFEITO MEDIDO: aqui era `getFullList({ sort: 'nome' })` SEM filtro. A
   * coleção `parceiros` guarda 3.848 fornecedores sincronizados do TGFPAR
   * (`codparc` preenchido) mais o cadastro manual (`codparc` = 0/null). Sem
   * o filtro, o @menção oferecia os 3.848 do ERP em qualquer empresa.
   *
   * O filtro é o MESMO que a tela Parceiros & Contatos já usa (decisão de
   * 11/12): `codparc = 0 || codparc = null`. Rodar no SERVIDOR importa —
   * baixar 3.848 registros por abertura de aba é caro e inútil.
   */
  useEffect(() => {
    if (abaSidebar !== 'mensagens') return
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb.collection('parceiros').getFullList({
          filter: 'codparc = 0 || codparc = null',
          sort: 'nome',
        })
        if (vivo) {
          setParceirosMencao(
            rs.map((r: any) => ({ id: String(r.id), nome: String(r.nome || r.descricao || '') })),
          )
        }
      } catch (_e) {
        if (vivo) setParceirosMencao([])
      }
    })()
    return () => {
      vivo = false
    }
  }, [abaSidebar])

  const parceirosFiltrados = parceirosMencao
    .filter((p) => p.nome && p.nome.toLowerCase().indexOf(filtroMencao.toLowerCase()) >= 0)
    .slice(0, 8)

  // ITEM 2a — empresas vindas do cadastro (fallback nas 3 do grupo)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb.collection('empresas').getFullList({ sort: 'nome' })
        const nomes = rs.map((r: any) => String(r.nome || r.descricao || '')).filter(Boolean)
        if (vivo) setEmpresasDisponiveis(nomes)
      } catch (_e) {
        if (vivo) setEmpresasDisponiveis(['Casafruti', 'Extrafruti', 'FoldBox'])
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  // ITEM 2b — usuários para o dropdown de responsável
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb.collection('users').getFullList({ sort: 'name' })
        if (vivo) {
          setUsuariosDisponiveis(
            rs.map((r: any) => ({
              nome: String(r.name || r.nome || r.email || ''),
              area: String(r.area || ''),
            })),
          )
        }
      } catch (_e) {
        if (vivo) setUsuariosDisponiveis([])
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  // ITEM 2b1 — marca/desmarca um parceiro na seleção
  const alternarParceiro = (id: string) => {
    setParceirosSelecionados((atual) =>
      atual.includes(id) ? atual.filter((x) => x !== id) : atual.concat([id]),
    )
  }
  // item 2a: e-mail de cada parceiro, para detectar que é a MESMA pessoa
  // do responsável (caso real: o próprio Leonardo vinculado como parceiro)
  const [emailsParceiros, setEmailsParceiros] = useState<Record<string, string>>({})
  // e-mail dos usuários responsáveis (para a mesma comparação)
  const [emailsResponsaveis, setEmailsResponsaveis] = useState<Record<string, string>>({})

  useEffect(() => {
    let vivo = true
    const ids: string[] = Array.isArray(detalhe?.responsaveis_ids)
      ? detalhe.responsaveis_ids.map((x: any) => String(x)).filter((x) => !!x)
      : []
    if (!ids.length) {
      setEmailsResponsaveis({})
      return
    }
    ;(async () => {
      const mapa: Record<string, string> = {}
      for (const id of ids) {
        try {
          const u = await pb.collection('users').getOne(id)
          const em = String((u as any).email || '')
          if (em) mapa[id] = em
        } catch (_e) {
          /* usuário removido */
        }
      }
      if (vivo) setEmailsResponsaveis(mapa)
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Array.isArray(detalhe?.responsaveis_ids) ? detalhe.responsaveis_ids.join(',') : ''])
  // item 2b1: o menu "…" vive num portal fora do Dialog; preciso saber
  // quando ele está aberto para o clique de fechar não derrubar a tela.
  const [menuAberto, setMenuAberto] = useState(false)
  // item 2d: tela de CRUD dos status (só Admin)
  const [statusAberto, setStatusAberto] = useState(false)
  // ids dos parceiros da tarefa (campo JSON), independente da ordem de render
  const idsParceiros: string[] = (() => {
    let ids: any = detalhe?.parceiros
    if (typeof ids === 'string') {
      try {
        ids = JSON.parse(ids)
      } catch {
        ids = []
      }
    }
    if (!Array.isArray(ids)) return []
    return ids.map((x: any) => String(x)).filter((x) => !!x)
  })()
  const chaveParceiros = idsParceiros.join(',')

  useEffect(() => {
    let vivo = true
    if (!chaveParceiros) {
      setNomesParceiros({})
      return
    }
    ;(async () => {
      const mapa: Record<string, string> = {}
      const mapaEmail: Record<string, string> = {}
      for (const id of chaveParceiros.split(',')) {
        try {
          const p = await pb.collection('parceiros').getOne(id)
          const nome = (p as any).nome || (p as any).nome_fantasia || (p as any).razao_social || ''
          if (nome) mapa[id] = String(nome)
          const em = (p as any).email || ''
          if (em) mapaEmail[id] = String(em)
        } catch (_e) {
          /* parceiro inexistente: fica sem nome */
        }
      }
      if (vivo) {
        setNomesParceiros(mapa)
        setEmailsParceiros(mapaEmail)
      }
    })()
    return () => {
      vivo = false
    }
  }, [chaveParceiros])

  const [editandoInline, setEditandoInline] = useState(false)
  const [inlineSalvando, setInlineSalvando] = useState(false)
  const [inlineErro, setInlineErro] = useState('')
  // 23/11/2026 — ITEM 3c: permitir incluir parceiro/contato na edição.
  // `parceiros` é campo JSON (array de IDs) na coleção `tarefas`.
  const [parceirosEdit, setParceirosEdit] = useState<string[]>([])
  const [listaParceiros, setListaParceiros] = useState<Array<{ id: string; nome: string }>>([])
  const [campos, setCampos] = useState({
    titulo: '',
    descricao: '',
    prazo: '',
    responsavel: '',
    prioridade_p: 'P2',
    status_kanban: 'a_fazer',
    empresa: '',
    recorrencia: 'Nenhuma',
  })

  const abrirEdicaoInline = () => {
    // ITEM 2b1 — carrega a seleção atual de parceiros ao entrar em edição
    try {
      let ids: any = detalhe?.parceiros
      if (typeof ids === 'string') ids = JSON.parse(ids)
      setParceirosSelecionados(Array.isArray(ids) ? ids.map((x: any) => String(x)) : [])
    } catch (_e) {
      setParceirosSelecionados([])
    }
    setCampos({
      titulo: String(detalhe?.titulo || ''),
      descricao: String(detalhe?.descricao || ''),
      /**
       * PRAZO PARA `datetime-local` — item 2a (08/12/2026)
       * ==================================================
       * Antes cortava em 10 caracteres (`slice(0, 10)`) e a HORA sumia ao
       * entrar em edição — o campo abria como só-data e, ao salvar, gravava
       * meia-noite. Agora devolve "AAAA-MM-DDTHH:mm", que é o formato do
       * `datetime-local`, convertido para o fuso do usuário.
       */
      prazo: (() => {
        const bruto = detalhe?.prazo ? String(detalhe.prazo) : ''
        if (!bruto) return ''
        /* meia-noite UTC = dia inteiro: entra só com a data */
        if (bruto.length === 10 || /[T ]00:00(:00)?(\.0+)?Z?$/.test(bruto)) {
          return bruto.slice(0, 10)
        }
        const dt = new Date(bruto.includes('T') ? bruto : bruto.replace(' ', 'T'))
        if (isNaN(dt.getTime())) return bruto.slice(0, 10)
        const p = (n: number) => String(n).padStart(2, '0')
        return (
          dt.getFullYear() +
          '-' +
          p(dt.getMonth() + 1) +
          '-' +
          p(dt.getDate()) +
          'T' +
          p(dt.getHours()) +
          ':' +
          p(dt.getMinutes())
        )
      })(),
      responsavel: String(detalhe?.responsavel || ''),
      prioridade_p: String(detalhe?.prioridade_p || 'P2'),
      status_kanban: String(detalhe?.status_kanban || 'a_fazer'),
      empresa: String(detalhe?.empresa || ''),
      recorrencia: String(detalhe?.recorrencia || 'Nenhuma'),
    })
    // item 3c: parte dos parceiros já vinculados
    {
      let ids: any = detalhe?.parceiros
      if (typeof ids === 'string') {
        try {
          ids = JSON.parse(ids)
        } catch {
          ids = []
        }
      }
      setParceirosEdit(Array.isArray(ids) ? ids.map((x: any) => String(x)) : [])
    }
    setInlineErro('')
    setEditandoInline(true)
  }

  const salvarInline = async () => {
    if (!detalhe?.id || inlineSalvando) return
    if (!campos.titulo.trim()) {
      setInlineErro('O título é obrigatório.')
      return
    }
    setInlineSalvando(true)
    setInlineErro('')
    try {
      const dados: Record<string, any> = {
        titulo: campos.titulo.trim(),
        descricao: campos.descricao.trim(),
        responsavel: campos.responsavel.trim(),
        prioridade_p: campos.prioridade_p,
        status_kanban: campos.status_kanban,
        recorrencia: campos.recorrencia || 'Nenhuma',
      }
      /**
       * PRAZO: ENVIAR O INSTANTE INTEIRO — 08/12/2026
       * =============================================
       * O DONO: "ao editar tarefa e alterar data/hora não está gravando a
       * edição". O histórico da tarefa registrava
       *   "Título alterado; prazo removido"
       * — ou seja, o PATCH chegava com o prazo VAZIO.
       *
       * DUAS CAUSAS AQUI:
       *
       * 1) CONCATENAÇÃO DUPLA. `campos.prazo` vem do `datetime-local` como
       *    "AAAA-MM-DDTHH:mm". O código somava `+ 'T12:00:00.000Z'`, gerando
       *    "2026-12-16T19:30T12:00:00.000Z" — string inválida, que o
       *    PocketBase recusa ou grava como vazio.
       *
       * 2) CAMPO VAZIO NÃO ERA ENVIADO. Se o usuário limpasse a data, o
       *    `if` pulava a chave e o valor antigo permanecia no banco.
       *
       * Agora: valor com hora vira ISO válido; data pura (dia inteiro) vira
       * meia-noite UTC, que é a convenção do sistema; vazio é enviado como
       * vazio (limpa de verdade).
       */
      const pz = String(campos.prazo || '').trim()
      if (!pz) {
        dados.prazo = ''
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(pz)) {
        /* só a data: dia inteiro na convenção do sistema */
        dados.prazo = pz + 'T00:00:00.000Z'
      } else {
        /* "AAAA-MM-DDTHH:mm" (ou com segundos): converte para UTC real,
           considerando o fuso do navegador — sem concatenar nada */
        const d = new Date(pz)
        dados.prazo = isNaN(d.getTime()) ? pz : d.toISOString()
      }
      dados.empresa = campos.empresa.trim()
      // item 3c: grava os parceiros quando o usuário alterou a lista
      if (parceirosEdit.length > 0) {
        dados.parceiros = parceirosEdit
      }

      // ITEM 2b1 — grava a seleção de parceiros (JSON de IDs)
      dados.parceiros = parceirosSelecionados

      // ITEM 2b.1: se a estrutura do entregável mudou no modo edição,
      // versiona e reinicia as confirmações (regra do briefing).
      if (entregavelLocal && entregavelLocal.estrutura_alterada) {
        const nova = JSON.parse(JSON.stringify(entregavelLocal))
        nova.versao = Number(entregavel?.versao || 1) + 1
        nova.atualizado_em = new Date().toISOString()
        nova.itens = (nova.itens || []).map((it: any) => ({
          ...it,
          confirmado: false,
          confirmado_em: '',
        }))
        delete nova.estrutura_alterada
        dados.entregavel = nova
      }
      await pb.collection('tarefas').update(detalhe.id, dados)
      if (dados.entregavel) setEntregavelLocal(dados.entregavel)
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
      setEditandoInline(false)
    } catch (err: any) {
      const det =
        err?.response?.data?.message || err?.message || 'Não foi possível salvar a tarefa.'
      setInlineErro(String(det))
    } finally {
      setInlineSalvando(false)
    }
  }

  // ==========================================================================
  // 23/11/2026 — ITEM 4: CRUD de mensagens do chat para o grupo Admin.
  // A coleção `tarefas_chat` já libera; aqui só habilito a interface.
  // ==========================================================================
  const [ehAdmin, setEhAdmin] = useState(false)
  const [editandoMsgId, setEditandoMsgId] = useState<string | null>(null)
  const [textoEdicao, setTextoEdicao] = useState('')
  const [salvandoMsg, setSalvandoMsg] = useState(false)

  // ==========================================================================
  // 23/11/2026 — MEDIDO: `pb.authStore.model` vem VAZIO neste app (o registro
  // do usuário não é guardado no storage, só o token). Ler o grupo por ali
  // nunca funcionaria. Busco o usuário na API e leio `expand.grupo_id.nome`.
  // ==========================================================================
  useEffect(() => {
    let vivo = true
    ;(async () => {
      let admin = false
      try {
        // o `model`/`record` do authStore pode vir vazio: extraio o id do
        // próprio payload do token e, com ele, leio o usuário na API.
        let uid =
          pb.authStore.model?.id || pb.authStore.record?.id || (pb.authStore as any)?.baseModel?.id
        if (!uid) {
          try {
            const tok = String(pb.authStore.token || '')
            const corpo = tok.split('.')[1]
            if (corpo) {
              const b64 = corpo.replace(/-/g, '+').replace(/_/g, '/')
              const json = decodeURIComponent(
                atob(b64)
                  .split('')
                  .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
                  .join(''),
              )
              uid = JSON.parse(json).id
            }
          } catch (_e2) {
            uid = ''
          }
        }
        if (uid) {
          const u = await pb.collection('users').getOne(uid, { expand: 'grupo_id' })
          const g = (u as any).expand?.grupo_id
          const nome = typeof g === 'string' ? g : g?.nome || (u as any).grupoNome
          admin = String(nome || '').trim() === 'Admin'
        }
      } catch (_e) {
        admin = false
      }
      if (vivo) setEhAdmin(admin)
    })()
    return () => {
      vivo = false
    }
  }, [])

  const salvarEdicaoMsg = async (id: string) => {
    if (!id || salvandoMsg) return
    setSalvandoMsg(true)
    try {
      await pb.collection('tarefas_chat').update(id, { texto: textoEdicao })
      setEditandoMsgId(null)
      setTextoEdicao('')
      aoAtualizarChat?.()
    } catch (err: any) {
      toast({
        title: 'Não foi possível editar',
        description: err?.message || 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoMsg(false)
    }
  }

  const apagarMensagem = async (id: string) => {
    if (!id) return
    try {
      await pb.collection('tarefas_chat').delete(id)
      aoAtualizarChat?.()
    } catch (err: any) {
      toast({
        title: 'Não foi possível apagar',
        description: err?.message || 'Tente novamente.',
        variant: 'destructive',
      })
    }
  }

  // item 2c: mudança de status pelo clique no fluxo, com rollback
  const [mudandoStatus, setMudandoStatus] = useState(false)
  const mudarStatus = async (novo: string) => {
    if (!detalhe?.id || mudandoStatus) return
    if (String(detalhe.status_kanban || '') === novo) return
    setMudandoStatus(true)
    try {
      await pb.collection('tarefas').update(detalhe.id, { status_kanban: novo })
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      // não faz nada otimista: a tela só reflete o que o banco confirmou
      try {
        toast({
          title: 'Não foi possível mudar o status',
          description: err?.message || 'Tente novamente.',
          variant: 'destructive',
        })
      } catch (_e) {
        /* toast pode falhar fora do provider: o erro já foi tratado acima */
      }
    } finally {
      setMudandoStatus(false)
    }
  }

  const [expandSubtarefas, setExpandSubtarefas] = useState(true)
  // ITEM 2c — índice da subtarefa em edição (null = nenhuma)
  const [editandoSub, setEditandoSub] = useState<number | null>(null)
  const [expandAnexos, setExpandAnexos] = useState(true)
  const [abaLateral, setAbaLateral] = useState<'historico' | 'detalhes'>('detalhes')
  // FASE 4: o painel legado de Propriedades fica DESLIGADO. Prazo, prioridade
  // e status já aparecem no rail (posse) e na faixa de contexto (snapshot);
  // mantê-los aqui seria a terceira cópia, e o briefing proíbe duplicação.
  // A constante permite reativar pontualmente sem reescrever o bloco.
  const mostrarPainelLegado = false
  const [painelMobileAberto, setPainelMobileAberto] = useState(false)
  const [novaSub, setNovaSub] = useState('')
  const [subSalvando, setSubSalvando] = useState(false)
  const [subErro, setSubErro] = useState('')

  const [modalVincularAberto, setModalVincularAberto] = useState(false)
  const [projetosParaVincular, setProjetosParaVincular] = useState<
    Array<{ id: string; nome: string }>
  >([])
  const [projetoEscolhido, setProjetoEscolhido] = useState('')
  const [vinculando, setVinculando] = useState(false)
  const [erroVinculo, setErroVinculo] = useState('')
  const [modalDesvincularAberto, setModalDesvincularAberto] = useState(false)
  const [salvandoDesvinculo, setSalvandoDesvinculo] = useState(false)

  // ==========================================================================
  // 23/11/2026 — ITEM 1: status vindos da coleção `tarefas_status`.
  //
  // O grupo Admin pode criar, renomear, reordenar e desativar status pela
  // coleção. Aqui só LEIO a lista ativa; `ETAPAS` continua como valor
  // inicial e fallback, então a tela nunca fica sem etapas.
  //
  // Aprendizado desta sessão: NUNCA declarar esse estado vazio. Um array
  // vazio no primeiro render deixou `etapaAtualObj` undefined e derrubou o
  // modal inteiro (v0.0.943). O inicial é sempre ETAPAS.
  // ==========================================================================
  // item 2d: recarrega os status depois que o Admin edita na tela de CRUD
  const carregarEtapas = async () => {
    try {
      const rs = await pb
        .collection('tarefas_status')
        .getFullList({ sort: 'ordem', filter: 'ativo = true' })
      if (!rs.length) return
      const lidas = rs.map((r: any) => ({
        key: String(r.chave),
        label: String(r.rotulo),
        short: String(r.rotulo_curto || r.rotulo),
      }))
      if (lidas.length) setEtapasDb(lidas)
    } catch (_e) {
      /* mantém o que está na tela */
    }
  }

  const [etapasDb, setEtapasDb] = useState<{ key: string; label: string; short: string }[]>(
    ETAPAS.map((e) => ({ key: e.key, label: e.label, short: e.short })),
  )
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb
          .collection('tarefas_status')
          .getFullList({ sort: 'ordem', filter: 'ativo = true' })
        if (!vivo || !rs.length) return
        const lidas = rs.map((r: any) => ({
          key: String(r.chave),
          label: String(r.rotulo),
          short: String(r.rotulo_curto || r.rotulo),
        }))
        if (lidas.length) setEtapasDb(lidas)
      } catch (_e) {
        /* mantém ETAPAS */
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  // item 3c: lista de parceiros para o seletor da edição inline
  /**
   * SÓ CADASTRO MANUAL — TASK a, 13/12/2026
   * ======================================
   * Segundo ponto de vazamento do TGFPAR nesta tela (o outro é a lista do
   * @menção). Mesmo filtro, mesma razão: o seletor de parceiro da edição
   * inline não deve oferecer fornecedor do ERP.
   */
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb.collection('parceiros').getFullList({
          filter: 'codparc = 0 || codparc = null',
          sort: 'nome',
        })
        if (!vivo) return
        setListaParceiros(
          rs.map((r: any) => ({
            id: String(r.id),
            nome: String(r.nome || r.razao_social || r.id),
          })),
        )
      } catch (_e) {
        if (vivo) setListaParceiros([])
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  useEffect(() => {
    if (!modalVincularAberto) return
    let vivo = true
    ;(async () => {
      try {
        const rs = await pb.collection('projetos').getFullList({ sort: 'nome' })
        if (!vivo) return
        setProjetosParaVincular(
          rs.map((r: any) => ({ id: String(r.id), nome: String(r.nome || '(sem nome)') })),
        )
      } catch (_e) {
        if (vivo) setProjetosParaVincular([])
      }
    })()
    return () => {
      vivo = false
    }
  }, [modalVincularAberto])

  if (!detalhe) return null

  /**
   * SUBTAREFAS INVISÍVEIS — corrigido em 18/12/2026 (TAREFA TASK b)
   * ==============================================================
   * O campo `subtarefas` é JSON guardado como BYTES no PocketBase. O que a
   * tela recebia era `[91,123,34,...]` — um array de NÚMEROS. O teste
   * `Array.isArray(...)` passava, mas `s.ok` de um número é `undefined`, e o
   * `map` desenhava linhas vazias: nada aparecia.
   *
   * MEDIDO: 20 tarefas com subtarefas gravadas, nenhuma visível.
   *
   * Agora aceito os três formatos e devolvo sempre `[{texto, ok}]`. O texto
   * vem em `texto` numas tarefas e em `t` noutras — os dois convivem na base.
   */
  const normalizarSubs = (bruto: any): any[] => {
    if (!bruto) return []
    let arr: any = bruto
    /* array de bytes -> string JSON -> parse */
    if (Array.isArray(bruto) && bruto.length && typeof bruto[0] === 'number') {
      try {
        let s = ''
        for (const b of bruto) s += String.fromCharCode(b)
        /* bytes UTF-8: decodifica de verdade, senão acento vira lixo */
        const utf8 = decodeURIComponent(escape(s))
        arr = JSON.parse(utf8)
      } catch (_) {
        try {
          arr = JSON.parse(String.fromCharCode.apply(null, bruto))
        } catch (_e) {
          arr = []
        }
      }
    } else if (typeof bruto === 'string') {
      try {
        arr = JSON.parse(bruto)
      } catch (_) {
        arr = []
      }
    }
    if (!Array.isArray(arr)) return []
    return arr
      .map((s: any) => {
        if (!s || typeof s !== 'object') return null
        const texto = String(s.texto || s.t || s.titulo || '').trim()
        if (!texto) return null
        return { texto, ok: !!s.ok }
      })
      .filter(Boolean) as any[]
  }

  const subtarefas: any[] = normalizarSubs(detalhe.subtarefas)
  const totalSubs = subtarefas.length
  const concluidasCount = subtarefas.filter((s) => s.ok).length

  const adicionarSub = async () => {
    const texto = novaSub.trim()
    if (!texto) {
      setSubErro('Digite o texto da subtarefa.')
      return
    }
    setSubSalvando(true)
    setSubErro('')
    try {
      const novas = subtarefas.concat([{ texto, ok: false }])
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: novas })
      setNovaSub('')
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      setSubErro(String(err?.message || 'Falha ao adicionar.'))
    } finally {
      setSubSalvando(false)
    }
  }

  const alternarSub = async (idx: number) => {
    try {
      const novas = subtarefas.map((s, i) => (i === idx ? { ...s, ok: !s.ok } : s))
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: novas })
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      setSubErro(String(err?.message || 'Falha ao atualizar.'))
    }
  }

  // ITEM 2c (24/11/2026) — EDITAR SUBTAREFA. Antes só havia adicionar,
  // marcar e remover; o texto de uma subtarefa criada não podia ser
  // corrigido sem apagar e criar de novo.
  const editarSub = async (idx: number, texto: string) => {
    const t = String(texto || '').trim()
    if (!t) {
      setSubErro('O texto da subtarefa não pode ficar vazio.')
      return
    }
    try {
      const novas = subtarefas.map((s, i) => (i === idx ? { ...s, texto: t } : s))
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: novas })
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      setSubErro(String(err?.message || 'Falha ao editar.'))
    }
  }

  const removerSub = async (idx: number) => {
    try {
      const novas = subtarefas.filter((_, i) => i !== idx)
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: novas })
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      setSubErro(String(err?.message || 'Falha ao remover.'))
    }
  }

  const prioridadeNome = detalhe.prioridade_p || 'P2'
  const prioridadeLabel =
    prioridadeNome === 'P1' ? 'P1 — Alta' : prioridadeNome === 'P3' ? 'P3 — Baixa' : 'P2 — Normal'

  const statusAtual = detalhe.status_kanban || 'triagem'
  // blindagem tripla: nunca deixa o render sem objeto de etapa
  const etapas = etapasDb.length > 0 ? etapasDb : ETAPAS
  const etapaAtualObj =
    etapas.find((e) => e.key === statusAtual) ||
    etapas[0] ||
    ETAPAS.find((e) => e.key === statusAtual) ||
    ETAPAS[0]

  // ==========================================================================
  // EVOLUÇÃO (23/11/2026) — ESTADO DO RAIL DE FLUXO
  //
  // Regras do briefing materializadas aqui:
  //   · stepper acessível a qualquer usuário com acesso (sem gate de perfil)
  //   · retrocesso livre
  //   · "Concluído" exige TODOS os requisitos + ao menos 1 evidência
  //   · dias em atraso vem do BACKEND (`dias_atraso`), nunca recalculado aqui
  // ==========================================================================

  // dias em atraso: campo calculado no backend (hook). Fallback local só para
  // o caso de registro antigo, nunca para "corrigir" o backend.
  const diasAtraso = (() => {
    const d = Number((detalhe as any).dias_atraso)
    if (isFinite(d) && d > 0) return d
    return 0
  })()

  // entregável: estrutura versionada { versao, itens: [{nome, tipo, obrigatorio, confirmado}] }
  // `entregavelLocal` tem prioridade: é a cópia otimista após confirmar um
  // requisito, antes de a página recarregar o registro.
  const entregavel = (() => {
    try {
      if (entregavelLocal && Array.isArray(entregavelLocal.itens)) return entregavelLocal
      const p = (detalhe as any).entregavel
      if (!p) return null
      const o = typeof p === 'string' ? JSON.parse(p) : p
      if (!o || !Array.isArray(o.itens)) return null
      return o
    } catch (_e) {
      return null
    }
  })()
  const requisitosTotal = entregavel
    ? entregavel.itens.filter((i: any) => i && i.obrigatorio !== false).length
    : 0
  const requisitosConfirmados = entregavel
    ? entregavel.itens.filter((i: any) => i && i.obrigatorio !== false && i.confirmado).length
    : 0
  // evidências: anexos com nome de arquivo (campo `anexos` do PocketBase)
  const evidenciaCount = Array.isArray((detalhe as any).anexos) ? (detalhe as any).anexos.length : 0

  // ==========================================================================
  // FASE 4 — EXPORTAR A TRILHA (só leitura; nada volta para o servidor)
  // ==========================================================================
  const textoTrilha = () =>
    eventosTrilha
      .map((ev: any) => {
        const dt = ev.created ? String(ev.created).replace('T', ' ').slice(0, 16) : '—'
        return (
          dt +
          '\t' +
          (ev.descricao || ev.tipo) +
          '\t' +
          (ev.autor_nome || 'Sistema') +
          '\t' +
          (ev.origem || 'web')
        )
      })
      .join('\n')

  const copiarTrilha = async () => {
    try {
      await navigator.clipboard.writeText(textoTrilha())
    } catch (_e) {
      setAvisoConclusao('Não foi possível copiar a trilha neste navegador.')
    }
  }

  const baixarTrilhaCsv = () => {
    try {
      const cab = 'data\tevento\tautor\torigem\n'
      const csv = cab + textoTrilha()
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'trilha-' + (detalhe?.id || 'tarefa') + '.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch (_e) {
      setAvisoConclusao('Não foi possível gerar o CSV.')
    }
  }

  // ==========================================================================
  // FASE 3 — ENTREGÁVEL: confirmar um requisito
  //
  // O estado vive em `tarefas.entregavel.itens[i].confirmado`. O contador
  // "X de Y" NUNCA é gravado: é cálculo sobre os itens obrigatórios.
  // ==========================================================================
  const alternarRequisito = async (idx: number) => {
    if (!detalhe || !entregavel || salvandoRequisito) return
    setSalvandoRequisito(true)
    try {
      const copia = JSON.parse(JSON.stringify(entregavel))
      if (!copia.itens[idx]) return
      copia.itens[idx].confirmado = !copia.itens[idx].confirmado
      copia.itens[idx].confirmado_em = copia.itens[idx].confirmado ? new Date().toISOString() : ''
      copia.atualizado_em = new Date().toISOString()
      await pb.collection('tarefas').update(detalhe.id, { entregavel: copia })
      setEntregavelLocal(copia)
    } catch (err: any) {
      setAvisoConclusao(
        'Não foi possível salvar o requisito: ' +
          String(err?.message || err?.data?.message || 'erro'),
      )
    } finally {
      setSalvandoRequisito(false)
    }
  }

  // ==========================================================================
  // ITEM 2a — INSERIR A MENÇÃO DO PARCEIRO NO TEXTO
  //
  // Substitui o trecho "@filtro" pelo "@Nome Completo " e fecha a lista.
  // O parceiro mencionado fica marcado no texto; a notificação é disparada
  // pela mesma rota de chat que já existe para usuários.
  // ==========================================================================
  // ITEM 2b (24/11/2026) — o contato clicado não entrava na mensagem.
  //
  // DUAS CAUSAS prováveis, ambas tratadas aqui:
  //  1) a regex `@([^\s@]*)$` só casava quando o @ estava no FIM absoluto do
  //     texto. Se o usuário digitasse "@" no meio ou houvesse espaço depois,
  //     o replace não encontrava nada e o nome não entrava — sem erro visível.
  //  2) só existia o caminho do mouse (onMouseDown). Toque e teclado não
  //     inseriam.
  // Agora: procura o ÚLTIMO @ do texto, substitui o trecho depois dele pelo
  // nome e reposiciona o cursor no fim.
  // ==========================================================================
  // ITEM 2b (26/11/2026) — CAUSA RAIZ: DUAS FONTES DE TEXTO.
  //
  // O textarea é controlado por `textoChat`, que lê `chatTexto || novoChat`.
  // A inserção escrevia SÓ em `chatTexto`. Quando o modal recebe o texto por
  // `novoChat` (e `chatTexto` é ''), `setChatTexto(novo)` tinha efeito zero —
  // e como `novoChat` continuava preenchido, a expressão `chatTexto || novoChat`
  // devolvia o `novoChat` ANTIGO. Resultado: o contato era "selecionado" na
  // lista, a lista fechava e NADA aparecia na mensagem, sem erro nenhum.
  //
  // Correção: usar o MESMO setter e a MESMA fonte que o textarea usa
  // (`setTextoChat` + `textoChat`), que já respeitam prop, callback e estado
  // interno na ordem certa.
  // ==========================================================================
  // ATENÇÃO À ORDEM (TDZ): `textoChat` e `setTextoChat` são declarados mais
  // abaixo neste componente. Uma arrow function declarada AQUI capturaria
  // variáveis ainda no "temporal dead zone" e estouraria ao clicar. Por isso
  // a inserção usa `function` (hoisted) e lê as fontes de dentro do corpo,
  // no momento do clique — quando tudo já está inicializado.
  function inserirMencaoParceiro(p: any) {
    if (!p || !p.nome) return
    // Mesma fonte do textarea: `chatTexto || novoChat`. Se `chatTexto` estiver
    // vazio e `novoChat` preenchido, a leitura correta vem de `novoChat`.
    const atual = String(chatTexto || novoChat || '')
    const pos = atual.lastIndexOf('@')
    const novo = pos >= 0 ? atual.slice(0, pos) + '@' + p.nome + ' ' : atual + '@' + p.nome + ' '
    // Grava nas DUAS fontes: é isso que o textarea controlado enxerga, e o
    // valor não fica ambíguo se o pai trocar de fonte depois.
    try {
      if (aoDigitarChat) aoDigitarChat(novo)
      if (setChatTexto) setChatTexto(novo)
      if (setNovoChat) setNovoChat(novo)
    } catch (_e) {
      /* alguma prop ausente: as demais já receberam */
    }
    setMenuMencaoAberto(false)
    setFiltroMencao('')
    setIndiceMencao(0)
    try {
      const el = document.getElementById('campo-mensagem-tarefa') as HTMLTextAreaElement | null
      if (el) {
        el.value = novo
        el.focus()
        el.setSelectionRange(novo.length, novo.length)
      }
    } catch (_e) {
      /* foco best-effort */
    }
  }

  // ==========================================================================
  // ITEM 2b.1 — EDITAR O ENTREGÁVEL no modo edição
  //
  // Mudar a estrutura exige NOVA VERSÃO (regra do briefing) e reinicia as
  // confirmações. Aqui só alteramos a cópia local; o commit acontece no
  // "Salvar" do modo edição, com o aviso de reinício.
  // ==========================================================================
  // ITEM 2a — cria a estrutura do entregável do zero, no modo edição.
  // Nasce com um requisito em branco para o usuário digitar o nome.
  const criarEntregavelVazio = () => {
    setEntregavelLocal({
      versao: 1,
      titulo: '',
      itens: [{ ordem: 1, nome: '', tipo: 'texto', obrigatorio: true, confirmado: false }],
      estrutura_alterada: true,
    })
  }

  const alterarTituloEntregavel = (titulo: string) => {
    const base = entregavel || { versao: 1, titulo: '', itens: [] }
    const copia = JSON.parse(JSON.stringify(base))
    copia.titulo = titulo
    copia.estrutura_alterada = true
    setEntregavelLocal(copia)
  }

  const alterarNomeRequisito = (idx: number, nome: string) => {
    const base = entregavel || { versao: 1, itens: [] }
    const copia = JSON.parse(JSON.stringify(base))
    if (!copia.itens[idx]) return
    copia.itens[idx].nome = nome
    copia.estrutura_alterada = true
    setEntregavelLocal(copia)
  }

  const removerRequisito = (idx: number) => {
    const base = entregavel || { versao: 1, itens: [] }
    const copia = JSON.parse(JSON.stringify(base))
    copia.itens = copia.itens.filter((_: any, i: number) => i !== idx)
    copia.estrutura_alterada = true
    setEntregavelLocal(copia)
  }

  const adicionarRequisito = () => {
    const base = entregavel || { versao: 1, itens: [] }
    const copia = JSON.parse(JSON.stringify(base))
    copia.itens = copia.itens || []
    copia.itens.push({
      ordem: copia.itens.length + 1,
      nome: '',
      tipo: 'texto',
      obrigatorio: true,
      confirmado: false,
    })
    copia.estrutura_alterada = true
    setEntregavelLocal(copia)
  }

  // ==========================================================================
  // FASE 5 — NOVA VERSÃO DO ENTREGÁVEL
  //
  // Regra do briefing: alterar o entregável cria NOVA VERSÃO, REINICIA o
  // contador de confirmações e gera evento na trilha. O aviso prévio é dado
  // ANTES (bloco `avisoReinicio`), nunca depois.
  // ==========================================================================
  const novaVersaoEntregavel = async () => {
    if (!detalhe || !entregavel) return
    try {
      const copia = JSON.parse(JSON.stringify(entregavel))
      copia.versao = Number(copia.versao || 1) + 1
      copia.atualizado_em = new Date().toISOString()
      // reinicia TODAS as confirmações
      copia.itens = (copia.itens || []).map((it: any) => ({
        ...it,
        confirmado: false,
        confirmado_em: '',
      }))
      await pb.collection('tarefas').update(detalhe.id, { entregavel: copia })
      setEntregavelLocal(copia)
      setAvisoReinicio(false)
    } catch (err: any) {
      setAvisoConclusao(
        'Não foi possível criar a nova versão: ' +
          String(err?.message || err?.data?.message || 'erro'),
      )
    }
  }

  // ==========================================================================
  // FASE 3 — EVIDÊNCIA: anexa o arquivo que a tarefa exige
  // Grava em `tarefas.anexos` (campo file nativo) — o mesmo que a conclusão
  // verifica antes de habilitar a etapa "Concluído".
  // ==========================================================================
  const enviarEvidencia = async (ev: any) => {
    const arq = ev?.target?.files?.[0]
    if (!arq || !detalhe || enviandoEvidencia) return
    setEnviandoEvidencia(true)
    try {
      const fd = new FormData()
      fd.append('anexos', arq)
      await pb.collection('tarefas').update(detalhe.id, fd)
      if (typeof onMover === 'function') await onMover(detalhe, detalhe.status_kanban)
    } catch (err: any) {
      setAvisoConclusao(
        'Não foi possível anexar a evidência: ' +
          String(err?.message || err?.data?.message || 'erro'),
      )
    } finally {
      setEnviandoEvidencia(false)
      try {
        if (ev?.target) ev.target.value = ''
      } catch (_e) {
        /* input pode já ter sido desmontado */
      }
    }
  }

  // transição de etapa: registra e recarrega (o backend grava a trilha)
  const alterarEtapa = async (nova: string) => {
    if (!detalhe || nova === statusAtual) return
    setAlterandoEtapa(true)
    setAvisoConclusao('')
    try {
      // `onMover` já existe na página e faz o PATCH + recarga da lista.
      // Reutilizo em vez de abrir um segundo caminho de escrita.
      if (typeof onMover === 'function') {
        await onMover(detalhe, nova)
      } else {
        await pb.collection('tarefas').update(detalhe.id, { status_kanban: nova })
      }
    } catch (err: any) {
      setAvisoConclusao(
        'Não foi possível alterar a etapa: ' +
          String(err?.message || err?.data?.message || 'erro desconhecido'),
      )
    } finally {
      setAlterandoEtapa(false)
    }
  }

  const nomeEmpresa = detalhe.empresa || 'Geral'
  const responsavelNome = detalhe.responsavel
    ? limparTextoResponsavel(detalhe.responsavel)
    : 'Não definido'
  const iniciaisResp = detalhe.responsavel ? getIniciais(detalhe.responsavel) : '—'

  // ==========================================================================
  // 23/11/2026 — ITEM 2a DO DONO: "app está exibindo tag 'parceiro vinculado'
  // ... mesmo em existir na tarefa".
  //
  // ACHADO: `tarefas.parceiros` é campo JSON (array de IDs) e o backend NÃO
  // consegue fazer `expand` nele — `expand.parceiros` volta **null** mesmo
  // com a tarefa tendo 2 IDs (medido: Aruá com ["cxoarnd7blxuu02",
  // "kc6calrb86olh4h"] e expand null). Sem nome, o código caía no rótulo
  // genérico "Parceiro vinculado".
  //
  // CORREÇÃO: buscar os nomes direto na coleção `parceiros` pelos IDs e
  // guardar em estado. Assim a tag mostra o nome REAL. O rótulo genérico
  // só aparece se o parceiro tiver sido apagado (aí é informação útil).
  // ==========================================================================
  // (estados e efeito de parceiros declarados no TOPO do componente:
  //  depois do `if (!detalhe) return null` seriam hooks condicionais)
  // ==========================================================================
  // 23/11/2026 — ITEM 2a DO DONO: "app está reexibindo/duplicando tag do
  // responsável como 'parceiro vinculado'".
  //
  // MEDIDO na tarefa "Organizar e Importar: BALANCETES…":
  //   responsavel    = "[ CEO ] LÉO"
  //   parceiros      = ["52fd3qoruj0qntw"]
  //   parceiro 52fd… = Leonardo Lourenço — leonardo.lourenco@extrafruti.com.br
  // A MESMA pessoa aparecia duas vezes: como responsável e como parceiro,
  // com o rótulo genérico.
  //
  // CORREÇÃO: descartar o parceiro que é a própria pessoa do responsável,
  // comparando e-mail e nome normalizado (sem caixa, acento e prefixo
  // "[ XXX ]"). Assim a tag só aparece quando há OUTRA pessoa vinculada.
  // ==========================================================================
  const normPessoa = (v: any) =>
    String(v || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()

  const respNorm = normPessoa(
    limparTextoResponsavel
      ? limparTextoResponsavel(String(detalhe?.responsavel || ''))
      : detalhe?.responsavel,
  )
  // e-mail do responsável: a tarefa guarda o usuário em `responsaveis_ids`;
  // uso o mapa carregado abaixo para comparar com o e-mail do parceiro.
  const respEmail: string = (() => {
    const idsResp: string[] = Array.isArray(detalhe?.responsaveis_ids)
      ? detalhe.responsaveis_ids.map((x: any) => String(x))
      : []
    for (const idr of idsResp) {
      const em = emailsResponsaveis[idr]
      if (em) return em
    }
    return ''
  })()

  const parceirosDaTarefa: any[] = idsParceiros
    .map((id: string) => {
      const nome = nomesParceiros[id]
      const email = emailsParceiros[id]
      // se o nome ainda não chegou, NÃO mostra a tag (evita o rótulo
      // genérico piscando); se o parceiro não existe mais, avisa.
      if (!nome) return null
      // item 2a: é a mesma pessoa do responsável? não duplica
      const nomeNorm = normPessoa(nome)
      const ehMesmaPessoa =
        (!!email &&
          !!respEmail &&
          String(email).toLowerCase() === String(respEmail).toLowerCase()) ||
        (!!respNorm && !!nomeNorm && (nomeNorm === respNorm || nomeNorm.indexOf(respNorm) === 0))
      if (ehMesmaPessoa) return null
      return { id, nome }
    })
    .filter(Boolean) as any[]

  const ehProjeto =
    detalhe.origem === 'projeto' || detalhe.vinculo_tipo === 'projeto' || !!detalhe.projeto_id

  const tipoVinculo: 'projeto' | 'contrato' | 'ata' | 'tarefa' | 'tratamento' | 'nenhum' = ehProjeto
    ? 'projeto'
    : detalhe.vinculo_tipo === 'contrato'
      ? 'contrato'
      : detalhe.vinculo_tipo === 'ata'
        ? 'ata'
        : detalhe.vinculo_tipo === 'tratamento'
          ? 'tratamento'
          : detalhe.vinculo_tipo === 'tarefa'
            ? 'tarefa'
            : 'nenhum'

  const projetoId =
    detalhe.projeto_id || (detalhe.vinculo_tipo === 'projeto' ? detalhe.vinculo_id : '')
  const nomeProjeto = detalhe.expand?.projeto_id?.nome || ''
  const nomeMarco = detalhe.expand?.marco_id?.nome || ''
  const marcoId = detalhe.marco_id || ''

  const irParaProjeto = () => {
    if (!projetoId) return
    onClose()
    navigate('/projetos/' + projetoId)
  }
  const irParaMarco = () => {
    if (!projetoId) return
    onClose()
    navigate('/projetos/' + projetoId + (marcoId ? '?marco=' + marcoId : ''))
  }

  const recorrenciaLabel = detalhe.recorrencia || 'Nenhuma'
  const anexos: any[] = Array.isArray(detalhe.anexos) ? detalhe.anexos : []

  const handleConfirmarVinculo = async () => {
    if (!projetoEscolhido) {
      setErroVinculo('Escolha um projeto.')
      return
    }
    setVinculando(true)
    setErroVinculo('')
    try {
      await pb.collection('tarefas').update(detalhe.id, {
        projeto_id: projetoEscolhido,
        vinculo_tipo: 'projeto',
        origem: 'projeto',
      })
      const upd = await pb.collection('tarefas').getOne(detalhe.id, {
        expand: 'projeto_id,marco_id',
      })
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
      setModalVincularAberto(false)
      setProjetoEscolhido('')
      toast({ title: 'Tarefa vinculada', description: 'A tarefa agora conta no progresso.' })
    } catch (err: any) {
      setErroVinculo(String(err?.message || 'Não foi possível vincular.'))
    } finally {
      setVinculando(false)
    }
  }

  const handleConfirmarDesvinculo = async () => {
    setSalvandoDesvinculo(true)
    try {
      await pb.collection('tarefas').update(detalhe.id, {
        projeto_id: null,
        marco_id: null,
        vinculo_tipo: 'nenhum',
        origem: 'avulsa',
      })
      toast({
        title: 'Tarefa desvinculada',
        description: 'A tarefa agora é avulsa e deixou de contar no progresso do projeto.',
      })
      setModalDesvincularAberto(false)
      const upd = await pb.collection('tarefas').getOne(detalhe.id, {
        expand: 'projeto_id,marco_id',
      })
      if (onSubtarefasAtualizadas) onSubtarefasAtualizadas(upd)
    } catch (err: any) {
      toast({
        title: 'Erro ao desvincular',
        description: err?.message || 'Não foi possível desvincular a tarefa do projeto.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoDesvinculo(false)
    }
  }

  const textoChat = chatTexto || novoChat || ''
  const setTextoChat = (v: string) => {
    if (aoDigitarChat) aoDigitarChat(v)
    else if (setChatTexto) setChatTexto(v)
    else if (setNovoChat) setNovoChat(v)
  }
  const enviar = () => {
    if (onEnviarChat) onEnviarChat()
    else if (enviarChat) void enviarChat()
  }

  return (
    <Dialog
      open={!!detalhe}
      onOpenChange={(aberto) => {
        // item 2b1: não fecha enquanto o menu "…" estiver aberto
        if (!aberto && !menuAberto) onClose()
      }}
    >
      {/* ================================================================
          EVOLUÇÃO DA TELA DE TAREFA (23/11/2026) — CABEÇALHO EM DUAS LINHAS
          Linha 1: breadcrumb + "Voltar à lista"
          Linha 2: título + cluster de ações na ORDEM do briefing:
                   Compartilhar · Editar (sólido) · Excluir (outline/vermelho,
                   subordinado) · ⋯
          ================================================================ */}
      <DialogContent className="max-w-[96vw] xl:max-w-7xl w-full h-[92vh] max-h-[92vh] p-0 gap-0 overflow-hidden bg-white rounded-xl border border-[#E4E0D8] flex flex-col focus:outline-none">
        {/* ITEM 2e — o "X" do Dialog é ABSOLUTO no canto superior direito.
            Sem espaço reservado ele caía em cima do link "Voltar à lista".
            `pr-12` abre a faixa do X na linha 1. */}
        <header className="px-5 sm:px-6 pr-12 pt-3 pb-2.5 border-b border-[#E4E0D8] bg-white shrink-0">
          {/* ---------------- LINHA 1: breadcrumb + voltar ---------------- */}
          <div className="flex items-center gap-3 mb-1.5">
            {/* ITEM 2e — "Voltar à lista" saiu do canto superior direito.
                O X do Dialog é `absolute right-4 top-4` no primitivo e não
                há padding que resolva em todas as larguras. Trazendo o link
                para a ESQUERDA, o canto direito fica livre só para o X. */}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B6B68] hover:text-[#1C1B1A] shrink-0 py-1 px-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Voltar à lista</span>
            </button>
            <span className="text-[#C9C5BD] shrink-0">|</span>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6B6B68] min-w-0">
              <span className="hover:text-[#1C1B1A] cursor-pointer shrink-0" onClick={onClose}>
                Tarefas
              </span>
              <span className="text-[#C9C5BD] shrink-0">/</span>
              <span
                className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1B1A] shrink-0"
                onClick={onClose}
              >
                {detalhe.empresa ? (
                  <EmpresaIcon nome={detalhe.empresa} className="h-3 w-3 shrink-0" />
                ) : null}
                <span>{nomeEmpresa}</span>
              </span>
              <span className="text-[#C9C5BD] shrink-0">/</span>
              <span className="truncate text-[#8A8A86]">{detalhe.titulo}</span>
            </div>
          </div>

          {/* ---------------- LINHA 2: título + ações ---------------- */}
          <div className="flex items-start justify-between gap-3">
            <h2
              className="text-[17px] sm:text-[19px] font-bold text-[#1C1B1A] tracking-tight leading-snug min-w-0 pr-2"
              title={detalhe.titulo}
            >
              {detalhe.titulo}
            </h2>

            {/* botão de propriedades só no mobile (o rail ocupa o desktop) */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPainelMobileAberto((v) => !v)}
              className="h-8 px-2.5 text-[11px] text-gray-700 border-gray-200 lg:hidden flex items-center gap-1.5"
              title="Ver propriedades e chat"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#1E6B28]" />
              <span className="hidden sm:inline">Propriedades</span>
            </Button>

            <Button
              type="button"
              onClick={() => (editandoInline ? salvarInline() : abrirEdicaoInline())}
              disabled={inlineSalvando}
              className="h-8 px-3.5 text-xs font-semibold bg-[#1B5E20] hover:bg-[#0F3D13] text-white shadow-xs flex items-center gap-1.5"
            >
              {inlineSalvando ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pencil className="h-3.5 w-3.5" />
              )}
              <span>{editandoInline ? 'Salvar' : 'Editar'}</span>
            </Button>

            {editandoInline && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditandoInline(false)}
                disabled={inlineSalvando}
                className="h-8 px-3 text-[11px] font-semibold border-[#E4E0D8]"
              >
                Cancelar
              </Button>
            )}

            {/* ------------------------------------------------------------
                EXCLUIR — subordinado a Editar (outline, vermelho, menor).
                Confirmação citando o NOME da tarefa (regra do briefing).
                ------------------------------------------------------------ */}
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmandoExclusao(true)}
              className="h-7 px-2.5 text-[10px] font-medium text-[#C92A2A] border-[#E4E0D8] hover:bg-[#FDF3F3] hidden sm:inline-flex items-center gap-1"
              title="Excluir tarefa"
              aria-haspopup="dialog"
              aria-expanded={confirmandoExclusao}
            >
              <Trash2 className="h-3 w-3" />
              <span>Excluir</span>
            </Button>

            {confirmandoExclusao && (
              <div
                className="absolute right-2 top-full mt-1 z-50 w-[330px] rounded-lg p-3 text-left"
                style={{ background: '#FFFFFF', border: '1px solid #C92A2A' }}
                role="alertdialog"
                aria-label="Confirmar exclusão da tarefa"
              >
                <p className="text-[11px] font-bold" style={{ color: '#C92A2A' }}>
                  Excluir esta tarefa?
                </p>
                <p
                  className="text-[10.5px] mt-1 leading-snug font-semibold"
                  style={{ color: '#1C1B1A' }}
                >
                  “{detalhe?.titulo}”
                </p>
                <p className="text-[9.5px] mt-1 leading-snug" style={{ color: '#6B6B68' }}>
                  A exclusão fica registrada na trilha com o estado anterior e não pode ser
                  desfeita.
                </p>
                <div className="flex items-center gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmandoExclusao(false)
                      onExcluir(detalhe)
                    }}
                    className="text-[10px] font-semibold px-2.5 py-1 rounded text-white"
                    style={{ background: '#C92A2A', minHeight: 28 }}
                  >
                    Excluir definitivamente
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmandoExclusao(false)}
                    className="text-[10px] font-medium px-2.5 py-1 rounded"
                    style={{ border: '1px solid #E4E0D8', color: '#1C1B1A', minHeight: 28 }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* ==========================================================
                23/11/2026 — ITEM 2b1 DO DONO: "ao clicar no botão '…' e
                sair, o app fecha indevidamente a tela de tarefas".

                CAUSA: `DropdownMenu` do Radix renderiza em PORTAL, FORA do
                Dialog. O clique que fecha o menu é lido pelo Dialog como
                "clique fora" e ele chama onOpenChange(false) → onClose().
                Por isso a tela de tarefas fechava sozinha.

                CORREÇÃO: `onOpenChange` do menu registra quando ele está
                aberto, e o Dialog ignora interação externa nesse momento
                (`onInteractOutside` com preventDefault). Também desligo o
                `modal` do menu, que é o que bloqueia o pointer-events.
                ========================================================== */}
            <DropdownMenu modal={false} onOpenChange={(o) => setMenuAberto(o)}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 text-gray-600 border-gray-200 hover:bg-gray-50 hover:text-gray-900"
                  title="Mais ações"
                  aria-label="Mais opções"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 bg-white">
                <DropdownMenuItem
                  onClick={() => onCompartilhar(detalhe)}
                  className="sm:hidden flex items-center gap-2 text-xs font-medium cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5 text-gray-500" />
                  <span>Compartilhar</span>
                </DropdownMenuItem>
                {/* 23/11/2026 — ITEM 2b DO DONO: "Remover botão 'Excluir
                    tarefa' do ícone '…' à direita do botão compartilhar".
                    O excluir continua no botão próprio do header (desktop)
                    e no menu só no mobile, onde não há espaço para o botão.
                    O fechamento indevido da tela (item b1) vinha de o menu
                    executar onExcluir e desmontar o modal — sem esse item,
                    sair do menu não fecha mais nada. */}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* 24/11/2026 — ITEM 2e DO DONO: faixa "Modo edição" REMOVIDA.
            O texto explicativo não foi pedido na versão final do mockup. */}

        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* ==============================================================
              COLUNA 1 — RAIL DE FLUXO (~230px)
              Mostra o fluxo e a POSSE da tarefa. Toda transição é clicável e
              registra evento na trilha (o hook faz isso no backend).
              ============================================================== */}
          <aside
            className="w-[230px] shrink-0 hidden lg:flex flex-col overflow-y-auto"
            style={{ background: '#FBFAF7', borderRight: '1px solid #E4E0D8' }}
            aria-label="Etapas do fluxo da tarefa"
          >
            <div className="px-3 pt-3 pb-1">
              <p
                className="text-[9px] font-semibold uppercase tracking-wider"
                style={{ color: '#6B6B68' }}
              >
                Etapas do fluxo · clique para alterar
              </p>
            </div>

            <ol className="px-2 py-1">
              {etapas.map((e: any, idx: number) => {
                const ativa = e.key === statusAtual
                const iAtual = etapas.findIndex((x: any) => x.key === statusAtual)
                const concluida = iAtual >= 0 && idx < iAtual
                // "Concluído" só habilita com 5 requisitos + evidência
                const ehConclusao = e.key === 'concluido'
                // FASE 5 — GATE DE CONCLUSÃO
                // Regras do briefing, todas verificadas no clique:
                //   · todos os requisitos OBRIGATÓRIOS confirmados
                //   · ao menos 1 evidência anexada
                // O motivo do bloqueio é exibido junto ao controle, não só
                // como alerta genérico.
                const reqOk = requisitosConfirmados
                const reqTotal = requisitosTotal
                const temEvid = evidenciaCount > 0
                const faltamReq = Math.max(0, reqTotal - reqOk)
                const temEntregavel = reqTotal > 0
                /**
                 * GATE DE CONCLUSÃO — CORRIGIDO 08/12/2026 (Tarefas b)
                 * ====================================================
                 * O DONO: ao mover de "a fazer" para "concluído", o app exige
                 * evidência INDEVIDAMENTE.
                 *
                 * A regra correta (decisão dele, 07/12) é:
                 *   · tarefa SEM entregável ......... conclui direto
                 *   · tarefa COM entregável ......... exige requisitos + evidência
                 *
                 * Aqui só exige evidência quando há entregável E ele tem
                 * requisitos de fato. Antes, um `entregavel` vazio (estrutura
                 * criada mas sem itens) caía em `temEntregavel = false` para os
                 * requisitos, mas a checagem de evidência olhava apenas
                 * `ehConclusao` em outros pontos — e o usuário sem entregável
                 * via "falta anexar a evidência".
                 */
                const bloqueada = ehConclusao && temEntregavel && (faltamReq > 0 || !temEvid)
                const motivoBloqueio = !bloqueada
                  ? ''
                  : faltamReq > 0 && !temEvid
                    ? 'faltam ' + faltamReq + ' requisito(s) e a evidência'
                    : faltamReq > 0
                      ? 'faltam ' + faltamReq + ' de ' + reqTotal + ' requisitos'
                      : 'falta anexar a evidência'
                return (
                  <li key={e.key} className="relative">
                    {/* spine vertical */}
                    {idx < etapas.length - 1 && (
                      <span
                        className="absolute left-[13px] top-[26px] bottom-0 w-px"
                        style={{ background: '#E4E0D8' }}
                        aria-hidden="true"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (bloqueada) {
                          // FASE 5 — o clique bloqueado EXPLICA o que falta e
                          // leva o usuário ao ponto pendente (requisito aberto
                          // ou zona de evidência), em vez de só recusar.
                          setAvisoConclusao('Para concluir: ' + motivoBloqueio + '.')
                          const alvoId = faltamReq > 0 ? 'entregavel-secao' : 'evidencia-secao'
                          try {
                            const el = document.getElementById(alvoId)
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                              el.style.transition = 'box-shadow .4s'
                              el.style.boxShadow = '0 0 0 3px rgba(192,138,46,.45)'
                              setTimeout(() => {
                                el.style.boxShadow = 'none'
                              }, 1600)
                            }
                          } catch (_e) {
                            /* rolagem é melhoria, não requisito */
                          }
                          return
                        }
                        void alterarEtapa(e.key)
                      }}
                      disabled={alterandoEtapa}
                      className="w-full flex items-start gap-2 py-1.5 pl-1 pr-1.5 rounded text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40 hover:bg-[#F2EFE8] disabled:opacity-60"
                      aria-current={ativa ? 'step' : undefined}
                      aria-label={
                        'Etapa ' + e.label + (ativa ? ' (atual)' : concluida ? ' (concluída)' : '')
                      }
                    >
                      {/* nó */}
                      <span className="relative z-10 mt-0.5 shrink-0">
                        {ativa ? (
                          <span
                            className="h-[18px] w-[18px] rounded-full flex items-center justify-center"
                            style={{ background: '#1E6B28' }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          </span>
                        ) : concluida ? (
                          <span
                            className="h-[18px] w-[18px] rounded-full flex items-center justify-center"
                            style={{ background: '#7F9A85' }}
                          >
                            <CheckCircle2 className="h-3 w-3 text-white" />
                          </span>
                        ) : (
                          <span
                            className="h-[18px] w-[18px] rounded-full border-2 flex items-center justify-center bg-white"
                            style={{ borderColor: bloqueada ? '#C08A2E' : '#C9C5BD' }}
                          />
                        )}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1">
                          <span
                            className={
                              ativa
                                ? 'text-[11.5px] font-bold'
                                : concluida
                                  ? 'text-[11.5px] font-medium'
                                  : 'text-[11.5px] font-normal'
                            }
                            style={{
                              color: ativa ? '#1E6B28' : concluida ? '#1C1B1A' : '#6B6B68',
                            }}
                          >
                            {e.label}
                          </span>
                          {ativa && (
                            <span className="text-[9px]" style={{ color: '#1E6B28' }}>
                              ◀
                            </span>
                          )}
                        </span>
                        <span
                          className="block text-[9px] leading-tight mt-0.5"
                          style={{
                            color: ehConclusao && bloqueada ? '#C08A2E' : '#8A8A86',
                          }}
                        >
                          {ativa
                            ? 'etapa atual'
                            : concluida
                              ? 'concluída'
                              : ehConclusao
                                ? bloqueada
                                  ? 'clique para concluir · ' + motivoBloqueio
                                  : 'clique para concluir'
                                : 'não iniciada'}
                        </span>
                      </span>

                      <ChevronRight
                        className="h-3 w-3 mt-1 shrink-0"
                        style={{ color: '#C9C5BD' }}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                )
              })}
            </ol>

            {avisoConclusao && (
              <div
                className="mx-2 mb-1 px-2 py-1.5 rounded text-[9.5px] leading-tight"
                style={{ background: '#FDF8EC', color: '#8A6A24', border: '1px solid #EBD9AE' }}
                role="alert"
              >
                {avisoConclusao}
              </div>
            )}

            {/* 24/11/2026 — ITEM 2e: as duas notas do rail foram REMOVIDAS
                ("Alterar etapa registra o evento…" e "Qualquer usuário com
                acesso à tarefa pode alterar a etapa"). */}

            {/* ---------------- posse: campos com lápis ---------------- */}
            <div className="border-t px-3 py-2.5" style={{ borderColor: '#E4E0D8' }}>
              <div className="space-y-2">
                <div>
                  <p
                    className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                    style={{ color: '#9A9A96' }}
                  >
                    Responsável
                  </p>
                  {/* ITEM 2b — Responsável como DROPDOWN (lista de usuários),
                      não texto livre: evita nome digitado errado e casa com
                      o mesmo cadastro usado nas menções do chat. */}
                  {editandoInline ? (
                    <select
                      value={campos.responsavel}
                      onChange={(e) => setCampos({ ...campos, responsavel: e.target.value })}
                      aria-label="Responsável pela tarefa"
                      className="w-full h-6 rounded border px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                      style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                    >
                      <option value="">— selecionar —</option>
                      {usuariosDisponiveis.map((u: any) => (
                        <option key={u.nome} value={u.nome}>
                          {u.nome}
                          {u.area ? ' · ' + u.area : ''}
                        </option>
                      ))}
                      {/* mantém o valor atual mesmo se não estiver na lista */}
                      {campos.responsavel &&
                        !usuariosDisponiveis.some((u: any) => u.nome === campos.responsavel) && (
                          <option value={campos.responsavel}>{campos.responsavel}</option>
                        )}
                    </select>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-5 w-5 rounded-full text-white text-[8px] font-bold flex items-center justify-center shrink-0"
                        style={{ background: '#1E6B28' }}
                      >
                        {iniciaisResp}
                      </span>
                      <span
                        className="text-[8px] font-bold px-1 py-0.5 rounded shrink-0"
                        style={{ background: '#E9ECEF', color: '#6B6B68' }}
                        title="Área CTR"
                      >
                        CTR
                      </span>
                      <span
                        className="text-[11px] font-medium truncate"
                        style={{ color: '#1C1B1A' }}
                        title={responsavelNome}
                      >
                        {responsavelNome}
                      </span>
                      {/* ITEM 2b — o lápis agora ABRE a edição (antes era
                          apenas decorativo e o dono clicava sem efeito). */}
                      <button
                        type="button"
                        onClick={() => abrirEdicaoInline()}
                        className="ml-auto shrink-0 rounded p-0.5 hover:bg-[#F2EFE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
                        aria-label="Editar responsável e prioridade"
                        title="Editar responsável e prioridade"
                      >
                        <Pencil className="h-2.5 w-2.5" style={{ color: '#8A8A86' }} />
                      </button>
                    </div>
                  )}
                </div>

                {/* ======================================================
                    ITEM 2b1 — PARCEIRO / CONTATO como POPOVER multi-seleção.
                    Antes o bloco só aparecia quando já havia parceiro (não
                    dava para ADICIONAR) e o lápis não fazia nada. Agora:
                    · a seção existe SEMPRE, com ou sem parceiro;
                    · o botão abre um popover com a lista de parceiros
                      cadastrados (checkbox = seleciona um ou vários);
                    · a seleção é gravada em `tarefas.parceiros` (JSON).
                    ====================================================== */}
                <div>
                  <p
                    className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                    style={{ color: '#9A9A96' }}
                  >
                    Parceiro / Contato
                  </p>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (!editandoInline) abrirEdicaoInline()
                        setPopoverParceiro((v) => !v)
                      }}
                      className="w-full flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-[#F2EFE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
                      aria-haspopup="listbox"
                      aria-expanded={popoverParceiro}
                      aria-label="Selecionar parceiro ou contato"
                    >
                      <Users className="h-3 w-3 shrink-0" style={{ color: '#6B6B68' }} />
                      <span
                        className="text-[11px] font-medium truncate text-left"
                        style={{ color: parceirosSelecionados.length ? '#1C1B1A' : '#9A9A96' }}
                      >
                        {parceirosSelecionados.length
                          ? parceirosSelecionados
                              .map(
                                (id) =>
                                  (parceirosMencao.find((p) => p.id === id)?.nome || id) as string,
                              )
                              .join(', ')
                          : 'selecionar…'}
                      </span>
                      <ChevronDown
                        className="h-2.5 w-2.5 ml-auto shrink-0"
                        style={{ color: '#8A8A86' }}
                      />
                    </button>

                    {popoverParceiro && (
                      <div
                        className="absolute left-0 right-0 top-full mt-1 z-40 rounded border max-h-56 overflow-y-auto"
                        style={{ background: '#FFFFFF', borderColor: '#E4E0D8' }}
                        role="listbox"
                        aria-multiselectable="true"
                        aria-label="Parceiros e contatos"
                      >
                        {parceirosMencao.length === 0 ? (
                          <p className="px-2 py-2 text-[10px]" style={{ color: '#9A9A96' }}>
                            Nenhum parceiro cadastrado.
                          </p>
                        ) : (
                          parceirosMencao.map((pp) => {
                            const marcado = parceirosSelecionados.includes(pp.id)
                            return (
                              <label
                                key={pp.id}
                                className="flex items-center gap-1.5 px-2 py-1 cursor-pointer hover:bg-[#F7F6F2]"
                                style={{ background: marcado ? '#EEF4EF' : 'transparent' }}
                              >
                                <input
                                  type="checkbox"
                                  checked={marcado}
                                  onChange={() => alternarParceiro(pp.id)}
                                  className="h-3 w-3 shrink-0"
                                  aria-label={'Selecionar ' + pp.nome}
                                />
                                <span className="text-[11px] truncate" style={{ color: '#1C1B1A' }}>
                                  {pp.nome}
                                </span>
                              </label>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <p
                    className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                    style={{ color: '#9A9A96' }}
                  >
                    Prioridade
                  </p>
                  <div className="flex items-center gap-1.5">
                    {/* ITEM 2b.2: prioridade editável no modo edição */}
                    {editandoInline ? (
                      <select
                        value={campos.prioridade_p}
                        onChange={(e) => setCampos({ ...campos, prioridade_p: e.target.value })}
                        aria-label="Prioridade da tarefa"
                        className="w-full h-6 rounded border px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                        style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                      >
                        <option value="P1">P1 — Alta</option>
                        <option value="P2">P2 — Normal</option>
                        <option value="P3">P3 — Baixa</option>
                      </select>
                    ) : (
                      <span
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          background:
                            prioridadeNome === 'P1'
                              ? '#FDF3F3'
                              : prioridadeNome === 'P3'
                                ? '#EAF4FE'
                                : '#FFF9DB',
                          color:
                            prioridadeNome === 'P1'
                              ? '#C92A2A'
                              : prioridadeNome === 'P3'
                                ? '#1864AB'
                                : '#8A6A24',
                          border:
                            '1px solid ' +
                            (prioridadeNome === 'P1'
                              ? '#F5C2C2'
                              : prioridadeNome === 'P3'
                                ? '#BFE0FB'
                                : '#FFE066'),
                        }}
                      >
                        {prioridadeLabel}
                      </span>
                    )}
                    {!editandoInline && (
                      <button
                        type="button"
                        onClick={() => abrirEdicaoInline()}
                        className="ml-auto shrink-0 rounded p-0.5 hover:bg-[#F2EFE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
                        aria-label="Editar prioridade"
                        title="Editar prioridade"
                      >
                        <Pencil className="h-2.5 w-2.5" style={{ color: '#8A8A86' }} />
                      </button>
                    )}
                  </div>
                </div>

                {/* ITEM 2c/2d: Recorrência foi para a FAIXA DE CONTEXTO (o
                    mockup a coloca lá). Regra 10: um dado, um lugar. */}
              </div>
            </div>

            {/* ---------------- atraso: único lugar da tela ---------------- */}
            {diasAtraso > 0 && (
              <div
                className="mx-2 mb-3 px-2 py-1.5 rounded-r"
                style={{ background: '#FDF3F3', borderLeft: '3px solid #C92A2A' }}
                role="status"
              >
                <p className="text-[11px] font-bold" style={{ color: '#C92A2A' }}>
                  {diasAtraso} dias em atraso
                </p>
                <p className="text-[9px] mt-0.5" style={{ color: '#6B6B68' }}>
                  prazo {fmtDataCompleta(detalhe.prazo)}
                </p>
                <p className="text-[9px]" style={{ color: '#6B6B68' }}>
                  reagendar pelo modo edição
                </p>
              </div>
            )}
          </aside>

          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto px-5 sm:px-6 py-4">
            {/* 23/11/2026 — ITEM 2b DO DONO: a descrição sai daqui (acima do
                fluxo de status) e passa para DEPOIS da barra de status e
                ANTES de subtarefas. Ver o bloco "Descrição da tarefa" abaixo. */}

            {/* ================================================================
                FASE 3 — FAIXA DE CONTEXTO (snapshot da tarefa)
                Regra do briefing: cada informação aparece em UM único lugar.
                O rail já mostra a POSSE (responsável, parceiro, prioridade,
                recorrência); aqui fica o SNAPSHOT: empresa, prazo, status e
                subtarefas. Prazo/prioridade/status NÃO se repetem.
                ================================================================ */}
            {/* ITEM 2d — a faixa tinha 4 colunas para 5 células, então a
                Recorrência caía numa 2ª linha e aparecia CORTADA pelo
                `overflow-hidden`. Agora são 5 colunas (2 no mobile). */}
            <div
              className="grid grid-cols-2 lg:grid-cols-5 mb-4 rounded-lg"
              style={{ border: '1px solid #E4E0D8', background: '#FFFFFF' }}
            >
              {/* ITEM 2a — no modo edição a célula vira seletor de empresa
                  (com ícone + nome), não texto fixo. */}
              <div className="px-3 py-2" style={{ borderRight: '1px solid #E4E0D8' }}>
                <p
                  className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                  style={{ color: '#9A9A96' }}
                >
                  Empresa
                </p>
                {editandoInline ? (
                  /* ITEM 2a — DROPDOWN com ÍCONE + NOME em cada item.
                     O `<select>` nativo não aceita imagem/ícone por opção,
                     então virou um menu próprio com EmpresaIcon em cada
                     linha. Fecha ao clicar fora, no Esc ou ao escolher. */
                  <div className="relative" data-dropdown-empresa>
                    <button
                      type="button"
                      onClick={() => setDropdownEmpresa((v) => !v)}
                      aria-haspopup="listbox"
                      aria-expanded={dropdownEmpresa}
                      aria-label="Empresa da tarefa"
                      className="w-full flex items-center gap-1 rounded border px-1 py-0.5 text-[11px] bg-white hover:bg-[#FBFAF7] focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                      style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                    >
                      <EmpresaIcon
                        nome={campos.empresa || nomeEmpresa}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span className="truncate text-left flex-1">
                        {campos.empresa || nomeEmpresa}
                      </span>
                      <ChevronDown className="h-2.5 w-2.5 shrink-0" style={{ color: '#8A8A86' }} />
                    </button>

                    {dropdownEmpresa && (
                      <div
                        className="absolute left-0 top-full mt-1 z-40 min-w-[190px] rounded border py-0.5"
                        style={{ background: '#FFFFFF', borderColor: '#E4E0D8' }}
                        role="listbox"
                        aria-label="Empresas disponíveis"
                        onKeyDown={(ev) => {
                          if (ev.key === 'Escape') setDropdownEmpresa(false)
                        }}
                      >
                        {empresasDisponiveis.map((em) => {
                          const ativa = (campos.empresa || nomeEmpresa) === em
                          return (
                            <button
                              key={em}
                              type="button"
                              role="option"
                              aria-selected={ativa}
                              onClick={() => {
                                setCampos({ ...campos, empresa: em })
                                setDropdownEmpresa(false)
                              }}
                              className="w-full flex items-center gap-1.5 px-2 py-1 text-[11px] text-left hover:bg-[#F7F6F2] focus:outline-none focus-visible:bg-[#EEF4EF]"
                              style={{
                                background: ativa ? '#EEF4EF' : 'transparent',
                                color: '#1C1B1A',
                                fontWeight: ativa ? 600 : 400,
                              }}
                            >
                              <EmpresaIcon nome={em} className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate flex-1">{em}</span>
                              {ativa && (
                                <Check className="h-3 w-3 shrink-0" style={{ color: '#1E6B28' }} />
                              )}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  /* ITEM 2a (24/11) — no modo VISUALIZAÇÃO a empresa mostrava
                     só o nome. Agora exibe ícone + nome, igual ao dropdown. */
                  <p
                    className="text-[12px] font-bold truncate flex items-center gap-1"
                    style={{ color: '#1C1B1A' }}
                  >
                    <EmpresaIcon nome={nomeEmpresa} className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{nomeEmpresa}</span>
                  </p>
                )}
              </div>
              <div className="px-3 py-2" style={{ borderRight: '1px solid #E4E0D8' }}>
                <p
                  className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                  style={{ color: '#9A9A96' }}
                >
                  Prazo
                </p>
                {/**
                 * PRAZO COM DATA **E HORA** NESTE PAINEL — item 2a (08/12/2026)
                 * ============================================================
                 * O DONO: "não exibe data/hora ao editar uma tarefa" (print com
                 * Prazo = 30/11/2026, sem horário).
                 *
                 * CAUSA: este painel de detalhe ficou para trás. O formulário
                 * (`TarefaFormDialog`) já usa `datetime-local`, mas AQUI o campo
                 * era `type="date"` — só o dia — e a leitura usava
                 * `fmtDataCompleta`, que corta a hora com `slice(0, 10)`.
                 *
                 * Como é o painel que abre ao clicar na tarefa (e o do print),
                 * era ele que precisava mudar.
                 */}
                {editandoInline ? (
                  <input
                    type="datetime-local"
                    step={300}
                    value={campos.prazo}
                    onChange={(e) => setCampos({ ...campos, prazo: e.target.value })}
                    aria-label="Prazo da tarefa"
                    className="w-full rounded border px-1 py-0.5 text-[11px] bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                    style={{
                      borderColor: '#D6D2C8',
                      color: diasAtraso > 0 ? '#C92A2A' : '#1C1B1A',
                    }}
                  />
                ) : (
                  <p
                    className="text-[12px] font-bold tabular-nums"
                    style={{ color: diasAtraso > 0 ? '#C92A2A' : '#1C1B1A' }}
                  >
                    {fmtDataHora(detalhe.prazo)}
                  </p>
                )}
              </div>
              <div className="px-3 py-2" style={{ borderRight: '1px solid #E4E0D8' }}>
                <p
                  className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                  style={{ color: '#9A9A96' }}
                >
                  Status
                </p>
                {/* ITEM 2a — status como seletor no modo edição */}
                {editandoInline ? (
                  <select
                    value={campos.status_kanban}
                    onChange={(e) => setCampos({ ...campos, status_kanban: e.target.value })}
                    aria-label="Status da tarefa"
                    className="w-full rounded border px-1 py-0.5 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                    style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                  >
                    {etapas.map((et: any) => (
                      <option key={et.key} value={et.key}>
                        {et.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-[12px] font-bold truncate" style={{ color: '#1C1B1A' }}>
                    {etapaAtualObj.label}
                  </p>
                )}
              </div>
              <div className="px-3 py-2" style={{ borderRight: '1px solid #E4E0D8' }}>
                <p
                  className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                  style={{ color: '#9A9A96' }}
                >
                  Subtarefas
                </p>
                <p className="text-[12px] font-bold tabular-nums" style={{ color: '#1C1B1A' }}>
                  {(subtarefas || []).filter((s: any) => s?.concluida).length} de{' '}
                  {(subtarefas || []).length}
                </p>
              </div>
              {/* ITEM 2c — RECORRÊNCIA na faixa (o mockup pede; fica em UM
                  lugar só, por isso saiu do rail). */}
              <div className="px-3 py-2">
                <p
                  className="text-[8.5px] font-semibold uppercase tracking-wider mb-0.5"
                  style={{ color: '#9A9A96' }}
                >
                  Recorrência
                </p>
                {/* ITEM 2c — no modo edição a Recorrência vira select */}
                {editandoInline ? (
                  <select
                    value={campos.recorrencia}
                    onChange={(e) => setCampos({ ...campos, recorrencia: e.target.value })}
                    aria-label="Recorrência da tarefa"
                    className="w-full rounded border px-1 py-0.5 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                    style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                  >
                    {['Nenhuma', 'Diária', 'Semanal', 'Mensal', 'Bimestral', 'A definir'].map(
                      (rr) => (
                        <option key={rr} value={rr}>
                          {rr}
                        </option>
                      ),
                    )}
                  </select>
                ) : (
                  <p className="text-[12px] font-bold truncate" style={{ color: '#1C1B1A' }}>
                    {recorrenciaLabel}
                  </p>
                )}
              </div>
            </div>

            {/* ==========================================================
                23/11/2026 — ITEM 2a DO DONO: "inserir rótulo acima das tags
                exibidas sobre a barra de status. Ex: Prioridade, Responsável".

                Antes os chips ficavam soltos, sem dizer o que cada um era.
                Agora cada um tem seu RÓTULO acima, num grid que quebra linha
                em telas estreitas (antes era uma faixa com scroll horizontal).
                ========================================================== */}
            {/* FASE 4 — GRID LEGADO DESATIVADO. Prazo/prioridade/responsável
                já estão no rail e na faixa de contexto; manter isto aqui era
                a terceira cópia do mesmo dado. */}
            {mostrarPainelLegado && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-2 mb-4">
                <div className="min-w-0">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                    Prioridade
                  </p>
                  <span
                    className={cn(
                      'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border',
                      prioridadeNome === 'P1'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : prioridadeNome === 'P2'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-gray-100 text-gray-700 border-gray-200',
                    )}
                  >
                    {prioridadeLabel}
                  </span>
                </div>

                <div className="min-w-0">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                    Responsável
                  </p>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-gray-50 border border-gray-200 text-gray-800 max-w-full">
                    <span className="h-4 w-4 rounded-full bg-emerald-700 text-white font-bold text-[9px] flex items-center justify-center shrink-0">
                      {iniciaisResp}
                    </span>
                    <span className="truncate" title={responsavelNome}>
                      {responsavelNome}
                    </span>
                  </span>
                </div>

                {parceirosDaTarefa.length > 0 && (
                  <div className="min-w-0">
                    <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                      {parceirosDaTarefa.length > 1 ? 'Parceiros / Contatos' : 'Parceiro / Contato'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {parceirosDaTarefa.map((pc: any) => (
                        <span
                          key={'pc-' + pc.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-50 border border-sky-200 text-sky-900 max-w-full"
                          title={pc.nome || pc.id}
                        >
                          <Users className="h-3 w-3 text-sky-700 shrink-0" />
                          <span className="truncate">{pc.nome || pc.id}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="min-w-0">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                    Prazo
                  </p>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-gray-50 border border-gray-200 text-gray-700">
                    <Calendar className="h-3 w-3 text-gray-500 shrink-0" />
                    <span>{fmtDataCurta(detalhe.prazo)}</span>
                  </span>
                </div>

                {recorrenciaLabel !== 'Nenhuma' && (
                  <div className="min-w-0">
                    <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                      Recorrência
                    </p>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <Repeat className="h-3 w-3 text-emerald-700 shrink-0" />
                      <span>{recorrenciaLabel}</span>
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* ==========================================================
                23/11/2026 — ITEM 2c DO DONO: "O status de uma tarefa pode ser
                alterado clicando direto no status exibido no fluxo de status
                ou mudando pela caixa 'propriedades'".

                Cada etapa do fluxo agora é BOTÃO: clicar muda o status na
                hora, com atualização otimista e rollback se o backend
                recusar (nunca deixa a tela mentindo). A caixa Propriedades
                continua funcionando pelo caminho de edição.
                ========================================================== */}
            <div className="w-full flex items-center gap-1 mb-4">
              {ehAdmin && (
                <button
                  type="button"
                  onClick={() => setStatusAberto(true)}
                  className="shrink-0 h-5 w-5 rounded border text-[11px] font-bold flex items-center justify-center text-gray-500 hover:text-[#1B5E20] hover:border-[#1B5E20]"
                  style={{ borderColor: '#E5E7EB' }}
                  title="Gerenciar status (admin)"
                >
                  ⚙
                </button>
              )}
              {etapas.map((etapa, idx) => {
                const ativo = etapa.key === statusAtual
                return (
                  <div key={etapa.key} className="flex items-center flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => mudarStatus(etapa.key)}
                      disabled={mudandoStatus || ativo}
                      title={ativo ? 'Status atual' : 'Clique para mudar para ' + etapa.label}
                      className={cn(
                        'flex-1 text-center text-[10px] font-semibold px-1 py-1 rounded transition-colors',
                        ativo
                          ? 'bg-[#1B5E20] text-white'
                          : 'bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-700',
                        mudandoStatus && 'opacity-60 cursor-wait',
                      )}
                    >
                      {etapa.short}
                    </button>
                    {idx < etapas.length - 1 && (
                      <span className="text-gray-300 px-0.5 shrink-0">›</span>
                    )}
                  </div>
                )
              })}
            </div>

            {/* ==========================================================
                23/11/2026 — ITEM 2b DO DONO: "inserir caixa acima da caixa
                'descrição da tarefa' para editar título da tarefa".

                Antes o título só aparecia DENTRO do modo de edição (era um
                textarea escondido). Agora ele tem caixa própria, sempre
                visível, ACIMA da descrição — e o botão Editar/Salvar fica no
                rótulo do título, controlando os dois campos de uma vez.
                ========================================================== */}
            <section className="mb-3 mt-1">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-gray-700">Título da tarefa</span>
                <button
                  type="button"
                  onClick={() => (editandoInline ? salvarInline() : abrirEdicaoInline())}
                  disabled={inlineSalvando}
                  className="text-[11px] font-semibold text-[#1B5E20] hover:underline disabled:opacity-50"
                >
                  {editandoInline ? 'Salvar' : 'Editar'}
                </button>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                {editandoInline ? (
                  <textarea
                    value={campos.titulo}
                    onChange={(e) => setCampos({ ...campos, titulo: e.target.value })}
                    rows={2}
                    className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm font-semibold text-gray-800 bg-white resize-y focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                    placeholder="Título da tarefa"
                  />
                ) : (
                  <p className="text-sm font-semibold text-gray-800 whitespace-pre-wrap">
                    {detalhe.titulo || 'Sem título.'}
                  </p>
                )}
              </div>
            </section>

            <section className="mb-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-gray-700">Descrição da tarefa</span>
              </div>
              <div className="rounded-lg border border-gray-200 bg-[#F9FAFB] px-3 py-2">
                {editandoInline ? (
                  <textarea
                    value={campos.descricao}
                    onChange={(e) => setCampos({ ...campos, descricao: e.target.value })}
                    rows={3}
                    className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-700 bg-white resize-y focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                    placeholder="Descreva a tarefa…"
                  />
                ) : (
                  <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">
                    {detalhe.descricao || 'Sem descrição.'}
                  </p>
                )}
              </div>
              {inlineErro && (
                <p className="pt-1 text-[10px] text-red-600 leading-snug">{inlineErro}</p>
              )}
            </section>

            <div className="border-t border-gray-200 pt-3">
              <button
                type="button"
                onClick={() => setExpandSubtarefas((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-bold text-gray-700 mb-2"
              >
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 transition-transform',
                    !expandSubtarefas && '-rotate-90',
                  )}
                />
                Subtarefas
                <span className="font-normal text-gray-500">
                  ({concluidasCount} de {totalSubs} concluídas)
                </span>
              </button>

              {expandSubtarefas && (
                <div className="space-y-1.5">
                  {subtarefas.map((s, idx) => (
                    <div key={idx} className="flex items-center gap-2 group">
                      <button type="button" onClick={() => alternarSub(idx)} className="shrink-0">
                        {s.ok ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Circle className="h-4 w-4 text-gray-300" />
                        )}
                      </button>
                      {/* ITEM 2c — duplo clique no texto abre a edição */}
                      {editandoSub === idx ? (
                        <input
                          autoFocus
                          defaultValue={s.texto}
                          onBlur={(e) => {
                            void editarSub(idx, e.target.value)
                            setEditandoSub(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void editarSub(idx, (e.target as HTMLInputElement).value)
                              setEditandoSub(null)
                            }
                            if (e.key === 'Escape') setEditandoSub(null)
                          }}
                          aria-label={'Editar subtarefa ' + (idx + 1)}
                          className="flex-1 text-xs rounded border px-1.5 py-0.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                          style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                        />
                      ) : (
                        <span
                          onDoubleClick={() => setEditandoSub(idx)}
                          title="Duplo clique para editar"
                          className={cn(
                            'flex-1 text-xs cursor-text',
                            s.ok ? 'line-through text-gray-400' : 'text-gray-700',
                          )}
                        >
                          {s.texto}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditandoSub(idx)}
                        className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-[#1E6B28] shrink-0"
                        title="Editar subtarefa"
                        aria-label={'Editar subtarefa ' + (idx + 1)}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removerSub(idx)}
                        className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-600 shrink-0"
                        title="Remover subtarefa"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      value={novaSub}
                      onChange={(e) => setNovaSub(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          adicionarSub()
                        }
                      }}
                      placeholder="Adicionar subtarefa…"
                      className="flex-1 h-7 rounded border border-gray-300 px-2 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={adicionarSub}
                      disabled={subSalvando}
                      className="h-7 px-2 bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-[11px]"
                    >
                      {subSalvando ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                  {subErro && <p className="text-[10px] text-red-600">{subErro}</p>}
                </div>
              )}
            </div>

            {anexos.length > 0 && (
              <div className="border-t border-gray-200 pt-3 mt-3">
                <button
                  type="button"
                  onClick={() => setExpandAnexos((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-bold text-gray-700 mb-2"
                >
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 transition-transform',
                      !expandAnexos && '-rotate-90',
                    )}
                  />
                  Anexos <span className="font-normal text-gray-500">({anexos.length})</span>
                </button>
                {expandAnexos && (
                  <div className="space-y-1">
                    {anexos.map((a: any, i: number) => (
                      <a
                        key={i}
                        href={pb.files.getUrl(detalhe, a.nome || a)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 text-[11px] text-[#1B5E20] hover:underline"
                      >
                        <Paperclip className="h-3 w-3" />
                        <span className="truncate">{a.nome || a}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ================================================================
                FASE 3 — ENTREGÁVEL EXIGIDO (checklist verificável)
                A especificação deixa de ser texto corrido e vira estrutura:
                cada requisito tem nome, tipo, obrigatoriedade e estado.
                O gate de "Concluído" (rail) lê exatamente estes itens.
                ================================================================ */}
            <section className="mt-4" id="entregavel-secao">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold" style={{ color: '#1C1B1A' }}>
                  Entregável exigido
                  {requisitosTotal > 0 && (
                    <span className="font-normal" style={{ color: '#6B6B68' }}>
                      {' '}
                      · {requisitosTotal} requisitos
                    </span>
                  )}
                </span>
                {entregavel && (
                  <button
                    type="button"
                    onClick={() => {
                      // FASE 5 — AVISO PRÉVIO DE REINÍCIO
                      // Regra do briefing: "Alterar o entregável cria nova
                      // versão, reinicia o contador de confirmações e gera
                      // evento; antes de salvar, exibir aviso."
                      if (requisitosConfirmados > 0) setAvisoReinicio(true)
                      else void novaVersaoEntregavel()
                    }}
                    className="text-[9px] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40 rounded px-1"
                    style={{ color: '#6B6B68', border: '1px solid #E4E0D8' }}
                    title="Criar nova versão do entregável"
                  >
                    v{entregavel.versao || 1} · nova versão
                  </button>
                )}
              </div>

              {/* aviso prévio exigido pelo briefing */}
              {avisoReinicio && (
                <div
                  className="rounded-lg px-3 py-2 mb-1.5 text-[10.5px] leading-snug"
                  style={{ background: '#FDF8EC', border: '1px solid #EBD9AE', color: '#8A6A24' }}
                  role="alertdialog"
                  aria-label="Confirmação de nova versão do entregável"
                >
                  <p className="font-semibold">Alterar o entregável reinicia a conferência.</p>
                  <p className="mt-0.5">
                    {requisitosConfirmados} requisito(s) confirmado(s) será(ão) desmarcado(s).
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAvisoReinicio(false)
                        void novaVersaoEntregavel()
                      }}
                      className="text-[10px] font-semibold px-2 py-1 rounded text-white"
                      style={{ background: '#C08A2E' }}
                    >
                      Criar nova versão
                    </button>
                    <button
                      type="button"
                      onClick={() => setAvisoReinicio(false)}
                      className="text-[10px] font-medium px-2 py-1 rounded"
                      style={{ border: '1px solid #E4E0D8', color: '#1C1B1A' }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {!entregavel ? (
                /* ITEM 2a — ANTES esta caixa era só um aviso: não havia como
                   CRIAR o entregável em lugar nenhum, e o dono não conseguia
                   inserir requisitos. Agora, no modo edição, ela vira o ponto
                   de criação (começa com o primeiro requisito e permite somar
                   mais com "Adicionar requisito"). */
                <div
                  className="rounded-lg px-3 py-2.5 text-[11px]"
                  style={{ background: '#FBFAF7', border: '1px dashed #E4E0D8', color: '#6B6B68' }}
                >
                  {editandoInline ? (
                    <div className="space-y-1.5">
                      <p style={{ color: '#1C1B1A' }} className="font-medium">
                        Este entregável ainda não foi definido.
                      </p>
                      <p className="text-[10px]">
                        Crie os requisitos que a tarefa precisa entregar. Cada um vira um item
                        verificável e passa a bloquear a conclusão até ser confirmado.
                      </p>
                      <button
                        type="button"
                        onClick={criarEntregavelVazio}
                        className="mt-1 text-[11px] font-semibold inline-flex items-center gap-1 rounded px-2 py-1 text-white"
                        style={{ background: '#1E6B28' }}
                      >
                        <Plus className="h-3 w-3" />
                        Criar entregável
                      </button>
                    </div>
                  ) : (
                    <>
                      Nenhum entregável estruturado definido. Use <strong>Editar</strong> para criar
                      os requisitos verificáveis.
                    </>
                  )}
                </div>
              ) : (
                <div
                  className="rounded-lg overflow-hidden"
                  style={{ background: '#FBFAF7', border: '1px solid #E4E0D8' }}
                >
                  {/* BUG CORRIGIDO: o fallback era o texto de OUTRA tarefa
                      ("Planilha mensal de saldos de inventário…"), e aparecia
                      em toda tarefa nova. Sem título, mostra um texto neutro
                      ou nada (o usuário digita o que quiser na versão 2). */}
                  {editandoInline ? (
                    <div className="px-3 py-2">
                      <input
                        type="text"
                        value={entregavel.titulo || ''}
                        onChange={(e) => alterarTituloEntregavel(e.target.value)}
                        placeholder="Descreva o que a tarefa deve entregar…"
                        aria-label="Título do entregável"
                        className="w-full rounded border px-1.5 py-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                        style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                      />
                    </div>
                  ) : (entregavel.titulo || '').trim() ? (
                    <p className="px-3 py-2 text-[11px]" style={{ color: '#6B6B68' }}>
                      {entregavel.titulo}
                    </p>
                  ) : null}
                  {/* ITEM 2b.1 — no modo edição o NOME de cada requisito vira
                      input e é possível adicionar/remover item. Fora dele, só
                      confirmar (a estrutura é versionada e auditada). */}
                  <ul>
                    {entregavel.itens.map((it: any, idx: number) => {
                      const obrig = it.obrigatorio !== false
                      const ok = !!it.confirmado
                      if (editandoInline) {
                        return (
                          <li
                            key={idx}
                            className="flex items-center gap-1.5 px-3 py-1.5"
                            style={{ borderTop: '1px solid #E4E0D8' }}
                          >
                            <input
                              type="text"
                              value={it.nome || ''}
                              onChange={(e) => alterarNomeRequisito(idx, e.target.value)}
                              aria-label={'Nome do requisito ' + (idx + 1)}
                              className="flex-1 h-6 rounded border px-1.5 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E6B28]/25"
                              style={{ borderColor: '#D6D2C8', color: '#1C1B1A' }}
                            />
                            <button
                              type="button"
                              onClick={() => removerRequisito(idx)}
                              className="shrink-0 px-1 py-0.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C92A2A]/40"
                              style={{ color: '#C92A2A' }}
                              aria-label={'Remover requisito ' + (it.nome || idx + 1)}
                              title="Remover requisito"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </li>
                        )
                      }
                      return (
                        <li
                          key={idx}
                          className="flex items-center gap-2 px-3 py-1.5"
                          style={{ borderTop: '1px solid #E4E0D8' }}
                        >
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={ok}
                            aria-label={
                              'Requisito ' + it.nome + (ok ? ' confirmado' : ' não confirmado')
                            }
                            onClick={() => void alternarRequisito(idx)}
                            disabled={salvandoRequisito}
                            className="h-[16px] w-[16px] rounded-[3px] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40 disabled:opacity-50"
                            style={{
                              background: ok ? '#7F9A85' : '#FFFFFF',
                              border: ok ? '1px solid #7F9A85' : '1.5px solid #C9C5BD',
                            }}
                          >
                            {ok && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
                          </button>
                          <span
                            className="text-[11.5px] font-semibold"
                            style={{
                              color: '#1C1B1A',
                              textDecoration: ok ? 'line-through' : 'none',
                              opacity: ok ? 0.72 : 1,
                            }}
                          >
                            {it.nome}
                          </span>
                          <span className="ml-auto text-[9px]" style={{ color: '#9A9A96' }}>
                            {it.tipo || 'texto'}
                            {obrig ? ' · obrigatório' : ''}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  {/* progresso — cálculo sobre itens obrigatórios, nunca campo gravado */}
                  <div
                    className="flex items-center gap-2 px-3 py-2"
                    style={{ borderTop: '1px solid #E4E0D8' }}
                  >
                    <div
                      className="flex-1 h-1.5 rounded-full overflow-hidden"
                      style={{ background: '#E4E0D8' }}
                      role="progressbar"
                      aria-valuenow={requisitosConfirmados}
                      aria-valuemin={0}
                      aria-valuemax={requisitosTotal}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width:
                            requisitosTotal > 0
                              ? (requisitosConfirmados / requisitosTotal) * 100 + '%'
                              : '0%',
                          background: '#1E6B28',
                        }}
                      />
                    </div>
                    <span
                      className="text-[9.5px] font-semibold tabular-nums shrink-0"
                      style={{ color: '#6B6B68' }}
                    >
                      {requisitosConfirmados} de {requisitosTotal} confirmados
                    </span>
                  </div>
                  {editandoInline && (
                    <div className="px-3 pb-2">
                      <button
                        type="button"
                        onClick={adicionarRequisito}
                        className="text-[10px] font-semibold inline-flex items-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40 rounded px-1"
                        style={{ color: '#1E6B28' }}
                      >
                        <Plus className="h-3 w-3" />
                        Adicionar requisito
                      </button>
                    </div>
                  )}
                  <p
                    className="px-3 pb-2 text-[9px] flex items-center gap-1"
                    style={{ color: '#9A9A96' }}
                  >
                    <Clock className="h-2.5 w-2.5" />
                    Editável a qualquer momento · alterações ficam registradas no histórico.
                  </p>
                </div>
              )}
            </section>

            {/* ================================================================
                FASE 3 — EVIDÊNCIAS
                Obrigatória para concluir: o rail bloqueia "Concluído" sem ela.
                ================================================================ */}
            <section className="mt-4 mb-2" id="evidencia-secao">
              <div className="flex items-center justify-between mb-1.5">
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ color: '#1C1B1A' }}
                >
                  Evidências
                  <span
                    className="text-[8.5px] font-semibold px-1.5 py-0.5 rounded"
                    style={{
                      background: evidenciaCount > 0 ? '#EEF4EF' : '#FDF8EC',
                      color: evidenciaCount > 0 ? '#1E6B28' : '#8A6A24',
                      border: '1px solid ' + (evidenciaCount > 0 ? '#CBDCCF' : '#EBD9AE'),
                    }}
                  >
                    {evidenciaCount > 0 ? evidenciaCount + ' anexada(s)' : 'pendente'}
                  </span>
                </span>
              </div>
              <label
                className="flex flex-col items-center justify-center gap-1 rounded-lg py-4 cursor-pointer transition-colors hover:bg-[#FBFAF7] focus-within:ring-2 focus-within:ring-[#1E6B28]/40"
                style={{ border: '1.5px dashed #D6D2C8', background: '#FFFFFF' }}
              >
                <Upload className="h-4 w-4" style={{ color: '#9A9A96' }} />
                {/**
                 * EVIDÊNCIA ACEITA QUALQUER ARQUIVO — 03/12/2026
                 * ============================================
                 * O DONO: "a caixa evidências deve permitir anexar qualquer tipo
                 * de arquivo, incluindo mas não se limitando a .jpeg, .jpg,
                 * .mov, .avi, .png, etc, ao invés de somente .xlsx e .csv".
                 *
                 * O `accept` era a restrição: o navegador filtrava o seletor
                 * e mostrava só planilha. Removido — a caixa abre qualquer
                 * arquivo.
                 *
                 * A evidência de uma tarefa é uma FOTO do que foi feito, um
                 * vídeo do serviço, um PDF assinado. Restringir a planilha
                 * contrariava o próprio nome do campo.
                 */}
                <span className="text-[11px] text-center px-3" style={{ color: '#6B6B68' }}>
                  Arraste o arquivo aqui ou clique para anexar
                </span>
                <span className="text-[9px] text-center px-3" style={{ color: '#9A9A96' }}>
                  Obrigatório para concluir a tarefa · qualquer arquivo · até 50 MB
                </span>
                <input
                  type="file"
                  className="sr-only"
                  onChange={(ev) => void enviarEvidencia(ev)}
                  aria-label="Anexar evidência da tarefa"
                />
              </label>
            </section>
          </div>

          <aside
            className={cn(
              'w-full lg:w-[340px] shrink-0 border-t lg:border-t-0 lg:border-l border-gray-200 bg-[#F9FAFB] flex flex-col min-h-0',
              painelMobileAberto ? 'flex' : 'hidden lg:flex',
            )}
          >
            {/* ================================================================
                FASE 4 — ABAS MENSAGENS × HISTÓRICO
                Regra do briefing: a aba Mensagens contém APENAS conversa; a
                aba Histórico contém APENAS eventos de sistema. Nenhuma duplica
                a outra. Isto substitui o painel "Propriedades" antigo, que
                repetia prazo/prioridade/status já exibidos no rail.
                ================================================================ */}
            <div
              className="flex shrink-0 bg-white"
              style={{ borderBottom: '1px solid #E4E0D8' }}
              role="tablist"
              aria-label="Painel da tarefa"
            >
              <button
                type="button"
                role="tab"
                aria-selected={abaSidebar === 'mensagens'}
                onClick={() => setAbaSidebar('mensagens')}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
                style={{
                  color: abaSidebar === 'mensagens' ? '#0F4C3A' : '#6B6B68',
                  fontWeight: abaSidebar === 'mensagens' ? 700 : 400,
                  borderBottom:
                    abaSidebar === 'mensagens' ? '3px solid #0F4C3A' : '3px solid transparent',
                  minHeight: 44,
                }}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Mensagens · {chatMsgs?.length || 0}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={abaSidebar === 'historico'}
                onClick={() => setAbaSidebar('historico')}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B28]/40"
                style={{
                  color: abaSidebar === 'historico' ? '#0F4C3A' : '#6B6B68',
                  fontWeight: abaSidebar === 'historico' ? 700 : 400,
                  borderBottom:
                    abaSidebar === 'historico' ? '3px solid #0F4C3A' : '3px solid transparent',
                  minHeight: 44,
                }}
              >
                <History className="h-3.5 w-3.5" />
                <span>Histórico</span>
              </button>
            </div>

            {/* ---------------- ABA HISTÓRICO ---------------- */}
            {abaSidebar === 'historico' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 shrink-0" style={{ borderBottom: '1px solid #E4E0D8' }}>
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className="text-[8.5px] font-semibold uppercase tracking-wider"
                      style={{ color: '#6B6B68' }}
                    >
                      Trilha de auditoria
                    </p>
                    <span className="text-[9px] tabular-nums shrink-0" style={{ color: '#6B6B68' }}>
                      {totalEventos} evento{totalEventos === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="text-[9px] mt-0.5" style={{ color: '#9A9A96' }}>
                    Registro automático, somente leitura.
                  </p>
                </div>

                <div className="flex-1 overflow-y-auto px-3 py-2">
                  {carregandoTrilha ? (
                    <p className="text-[10px] py-4 text-center" style={{ color: '#9A9A96' }}>
                      <Loader2 className="h-3 w-3 animate-spin inline mr-1" />
                      carregando a trilha…
                    </p>
                  ) : eventosTrilha.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <History className="h-5 w-5 mb-2" style={{ color: '#C9C5BD' }} />
                      <p className="text-[11px] font-medium" style={{ color: '#6B6B68' }}>
                        Sem eventos ainda
                      </p>
                      <p className="text-[9.5px] mt-0.5 px-4" style={{ color: '#9A9A96' }}>
                        Cada alteração na tarefa passa a ser registrada aqui automaticamente.
                      </p>
                    </div>
                  ) : (
                    <ol className="relative">
                      {eventosTrilha.map((ev: any, i: number) => {
                        // nó por tipo — cores do briefing
                        const CORES: Record<string, { bg: string; borda: string }> = {
                          etapa: { bg: '#1E6B28', borda: '#1E6B28' },
                          reabertura: { bg: '#C92A2A', borda: '#C92A2A' },
                          prazo: { bg: '#FFFFFF', borda: '#C92A2A' },
                          conteudo: { bg: '#FFFFFF', borda: '#C9C5BD' },
                          entregavel: { bg: '#FFFFFF', borda: '#C9C5BD' },
                          evidencia: { bg: '#FFFFFF', borda: '#C08A2E' },
                          requisito: { bg: '#FFFFFF', borda: '#7F9A85' },
                          criacao: { bg: '#1C1B1A', borda: '#1C1B1A' },
                          exclusao: { bg: '#C92A2A', borda: '#C92A2A' },
                          comentario: { bg: '#FFFFFF', borda: '#E4E0D8' },
                          responsavel: { bg: '#FFFFFF', borda: '#C9C5BD' },
                        }
                        const c = CORES[ev.tipo] || { bg: '#FFFFFF', borda: '#C9C5BD' }
                        const dt = ev.created ? new Date(ev.created.replace(' ', 'T')) : null
                        const p2 = (n: number) => String(n).padStart(2, '0')
                        const stamp = dt
                          ? p2(dt.getDate()) +
                            '/' +
                            p2(dt.getMonth() + 1) +
                            '/' +
                            dt.getFullYear() +
                            ' ' +
                            p2(dt.getHours()) +
                            ':' +
                            p2(dt.getMinutes())
                          : '—'
                        const iniciais = (ev.autor_nome || '?')
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((s: string) => s[0])
                          .join('')
                          .toUpperCase()
                        return (
                          <li key={ev.id || i} className="relative pl-6 pb-2.5">
                            {/* spine */}
                            {i < eventosTrilha.length - 1 && (
                              <span
                                className="absolute left-[5px] top-3 bottom-0 w-px"
                                style={{ background: '#E4E0D8' }}
                                aria-hidden="true"
                              />
                            )}
                            {/* nó */}
                            <span
                              className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full"
                              style={{
                                background: c.bg,
                                border: '2px solid ' + c.borda,
                              }}
                              aria-hidden="true"
                            />
                            <p className="text-[9px] tabular-nums" style={{ color: '#9A9A96' }}>
                              {stamp}
                            </p>
                            <p
                              className="text-[10.5px] leading-snug mt-0.5"
                              style={{ color: '#1C1B1A' }}
                            >
                              {ev.descricao || ev.tipo}
                            </p>
                            <p className="flex items-center gap-1 mt-0.5">
                              <span
                                className="text-[8px] font-bold px-1 py-0.5 rounded shrink-0"
                                style={{ background: '#E9ECEF', color: '#6B6B68' }}
                              >
                                {iniciais || '?'}
                              </span>
                              <span className="text-[9px] truncate" style={{ color: '#6B6B68' }}>
                                {ev.autor_nome || 'Sistema'}
                                {ev.autor_area ? ' · ' + ev.autor_area : ''}
                              </span>
                              <span
                                className="text-[8.5px] ml-auto shrink-0"
                                style={{ color: '#9A9A96' }}
                              >
                                {ev.origem || 'web'}
                              </span>
                            </p>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                </div>

                <div className="px-3 py-2 shrink-0" style={{ borderTop: '1px solid #E4E0D8' }}>
                  <p
                    className="text-[8.5px] font-semibold uppercase tracking-wider mb-1"
                    style={{ color: '#6B6B68' }}
                  >
                    Exportar
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void copiarTrilha()}
                      className="text-[10px] font-medium px-2 py-1 rounded"
                      style={{ border: '1px solid #E4E0D8', color: '#1C1B1A', minHeight: 28 }}
                    >
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => void baixarTrilhaCsv()}
                      className="text-[10px] font-medium px-2 py-1 rounded"
                      style={{ border: '1px solid #E4E0D8', color: '#1C1B1A', minHeight: 28 }}
                    >
                      Baixar CSV
                    </button>
                  </div>
                  <p className="text-[8.5px] mt-1" style={{ color: '#9A9A96' }}>
                    Últimos {retencaoDias} dias · imutável
                  </p>
                </div>
              </div>
            )}

            <div
              className={cn(
                'flex-1 overflow-y-auto px-3 py-2.5',
                abaSidebar === 'historico' && 'hidden',
              )}
            >
              {/* ============================================================
                  FASE 4 — PAINEL DE PROPRIEDADES DESATIVADO
                  Regra do briefing: "cada informação aparece em UM único lugar.
                  Duplicação é regressão."
                  Prazo, Prioridade e Status já estão no rail (posse) e na
                  faixa de contexto (snapshot). Mantê-los aqui era a terceira
                  cópia. A sidebar direita passa a conter APENAS Mensagens e
                  Histórico.
                  O bloco fica preservado abaixo (não renderizado) para não
                  perder vínculo/anexos do histórico recente.
                  ============================================================ */}
              {abaLateral === 'detalhes' && mostrarPainelLegado && (
                <div className="space-y-0.5 text-[11px]">
                  {(tipoVinculo !== 'nenhum' || editandoInline) && (
                    <div className="py-1 border-b border-gray-100 text-gray-600 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-gray-500">
                          <Link2 className="h-3.5 w-3.5 text-gray-400" /> Vínculo
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditar(detalhe)}
                          className="flex items-center gap-1 text-gray-800 font-medium hover:text-[#1B5E20] hover:underline max-w-[170px] truncate"
                          title="Editar vínculo"
                        >
                          <span className="truncate">
                            {tipoVinculo === 'projeto'
                              ? 'Projeto'
                              : tipoVinculo === 'contrato'
                                ? 'Contrato'
                                : tipoVinculo === 'ata'
                                  ? 'Ata'
                                  : tipoVinculo === 'tratamento'
                                    ? 'Tratamento'
                                    : tipoVinculo === 'tarefa'
                                      ? 'Subtarefa'
                                      : 'Avulsa'}
                          </span>
                          <ChevronRight className="h-3 w-3 text-gray-400 shrink-0" />
                        </button>
                      </div>

                      {tipoVinculo === 'projeto' ? (
                        <div className="pl-5 text-[11px] space-y-0.5 text-gray-500">
                          <div className="truncate">
                            Proj:{' '}
                            <button
                              type="button"
                              onClick={irParaProjeto}
                              className="text-[#1B5E20] font-medium hover:underline"
                            >
                              {nomeProjeto || 'Projeto'}
                            </button>
                          </div>
                          <div className="truncate">
                            Marco:{' '}
                            <button
                              type="button"
                              onClick={irParaMarco}
                              className="text-gray-700 font-medium hover:underline"
                            >
                              {nomeMarco || 'Marco'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pl-5 text-[11px] text-gray-500">
                          <p>Esta tarefa não entra no progresso de projetos.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setErroVinculo('')
                              setProjetoEscolhido('')
                              setModalVincularAberto(true)
                            }}
                            className="mt-1 text-[#1B5E20] font-semibold hover:underline"
                          >
                            Vincular a projeto
                          </button>
                        </div>
                      )}

                      {tipoVinculo === 'projeto' && (
                        <button
                          type="button"
                          onClick={() => setModalDesvincularAberto(true)}
                          className="ml-5 text-[10px] text-red-600 hover:underline"
                        >
                          Desvincular do projeto
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between py-1 border-b border-gray-100 text-gray-600">
                    <span className="flex items-center gap-1.5 text-gray-500">
                      <Clock className="h-3.5 w-3.5 text-gray-400" /> Prazo
                    </span>
                    {editandoInline ? (
                      <input
                        type="date"
                        value={campos.prazo}
                        onChange={(e) => setCampos({ ...campos, prazo: e.target.value })}
                        className="h-7 rounded border border-gray-300 px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => abrirEdicaoInline()}
                        className="flex items-center gap-1 text-gray-800 font-medium hover:text-[#1B5E20] hover:underline"
                        title="Editar prazo"
                      >
                        <span>{fmtDataCompleta(detalhe.prazo)}</span>
                        <ChevronRight className="h-3 w-3 text-gray-400 shrink-0" />
                      </button>
                    )}
                  </div>

                  {(recorrenciaLabel !== 'Nenhuma' || editandoInline) && (
                    <div className="flex items-center justify-between py-1 border-b border-gray-100 text-gray-600">
                      <span className="flex items-center gap-1.5 text-gray-500">
                        <Repeat className="h-3.5 w-3.5 text-gray-400" /> Recorrência
                      </span>
                      {editandoInline ? (
                        <select
                          value={campos.recorrencia}
                          onChange={(e) => setCampos({ ...campos, recorrencia: e.target.value })}
                          className="h-7 rounded border border-gray-300 px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                        >
                          {['Nenhuma', 'Diária', 'Semanal', 'Mensal', 'Bimestral', 'A definir'].map(
                            (r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ),
                          )}
                        </select>
                      ) : (
                        <button
                          type="button"
                          onClick={() => abrirEdicaoInline()}
                          className="flex items-center gap-1 text-gray-800 font-medium hover:text-[#1B5E20] hover:underline"
                          title="Editar recorrência"
                        >
                          <span>{recorrenciaLabel}</span>
                          <ChevronRight className="h-3 w-3 text-gray-400 shrink-0" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between py-1 border-b border-gray-100 text-gray-600">
                    <span className="flex items-center gap-1.5 text-gray-500">
                      <Flag className="h-3.5 w-3.5 text-gray-400" /> Prioridade
                    </span>
                    {editandoInline ? (
                      <select
                        value={campos.prioridade_p}
                        onChange={(e) => setCampos({ ...campos, prioridade_p: e.target.value })}
                        className="h-7 rounded border border-gray-300 px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                      >
                        <option value="P1">Alta (P1)</option>
                        <option value="P2">Normal (P2)</option>
                        <option value="P3">Baixa (P3)</option>
                      </select>
                    ) : (
                      <button
                        type="button"
                        onClick={() => abrirEdicaoInline()}
                        className="flex items-center gap-1 text-gray-800 font-medium hover:text-[#1B5E20] hover:underline"
                        title="Editar prioridade"
                      >
                        <span>{prioridadeNome}</span>
                        <ChevronRight className="h-3 w-3 text-gray-400 shrink-0" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between py-1 text-gray-600">
                    <span className="flex items-center gap-1.5 text-gray-500">
                      <Activity className="h-3.5 w-3.5 text-gray-400" /> Status
                    </span>
                    {editandoInline ? (
                      <select
                        value={campos.status_kanban}
                        onChange={(e) => setCampos({ ...campos, status_kanban: e.target.value })}
                        className="h-7 rounded border border-gray-300 px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                      >
                        {etapas
                          .filter((et) => et.key !== 'triagem')
                          .map((et) => (
                            <option key={et.key} value={et.key}>
                              {et.label}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <button
                        type="button"
                        onClick={() => abrirEdicaoInline()}
                        className="flex items-center gap-1 text-gray-800 font-medium hover:text-[#1B5E20] hover:underline"
                        title="Editar status"
                      >
                        <span>{etapaAtualObj.label}</span>
                        <ChevronRight className="h-3 w-3 text-gray-400 shrink-0" />
                      </button>
                    )}
                  </div>

                  {/* item 3c: parceiro/contato na edição inline */}
                  {editandoInline && (
                    <div className="py-1 border-t border-gray-100 text-gray-600 space-y-1">
                      <span className="flex items-center gap-1.5 text-gray-500">
                        <Users className="h-3.5 w-3.5 text-gray-400" /> Parceiro / Contato
                      </span>
                      <select
                        value=""
                        onChange={(e) => {
                          const id = e.target.value
                          if (id && !parceirosEdit.includes(id)) {
                            setParceirosEdit([...parceirosEdit, id])
                          }
                        }}
                        className="w-full h-7 rounded border border-gray-300 px-1 text-[11px] bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                      >
                        <option value="">+ Incluir parceiro…</option>
                        {listaParceiros
                          .filter((p) => !parceirosEdit.includes(p.id))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nome}
                            </option>
                          ))}
                      </select>
                      {parceirosEdit.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {parceirosEdit.map((id) => {
                            const pc = listaParceiros.find((x) => x.id === id)
                            return (
                              <span
                                key={id}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] text-sky-900"
                              >
                                <span className="truncate max-w-[120px]">
                                  {pc ? pc.nome : 'Parceiro'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setParceirosEdit(parceirosEdit.filter((x) => x !== id))
                                  }
                                  className="text-sky-700 hover:text-red-600"
                                  title="Remover"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {inlineErro && (
                    <p className="pt-1.5 text-[10px] text-red-600 leading-snug">{inlineErro}</p>
                  )}
                </div>
              )}

              {/* ============================================================
                  PENDÊNCIA 3 — FAIXA DE PARTICIPANTES
                  O briefing pede os chips (iniciais + área + nome) acima da
                  conversa, com a contagem de participantes. Isso NÃO duplica
                  o rail: lá é posse (responsável único), aqui é quem
                  participa da conversa.
                  ============================================================ */}
              <div
                className="flex flex-wrap items-center gap-1.5 mb-2 pb-2"
                style={{ borderBottom: '1px solid #E4E0D8' }}
              >
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded"
                  style={{ background: '#F2F5F3', border: '1px solid #E4E0D8' }}
                >
                  <span
                    className="h-4 w-4 rounded-full text-white text-[7px] font-bold flex items-center justify-center shrink-0"
                    style={{ background: '#1E6B28' }}
                  >
                    {iniciaisResp}
                  </span>
                  <span
                    className="text-[8px] font-bold px-1 rounded shrink-0"
                    style={{ background: '#E9ECEF', color: '#6B6B68' }}
                  >
                    CTR
                  </span>
                  <span className="text-[10px] font-medium" style={{ color: '#1C1B1A' }}>
                    {responsavelNome}
                  </span>
                </span>

                {parceirosDaTarefa.map((pc: any) => (
                  <span
                    key={'part-' + pc.id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded"
                    style={{ background: '#F2F5F3', border: '1px solid #E4E0D8' }}
                  >
                    <span
                      className="h-4 w-4 rounded-full text-white text-[7px] font-bold flex items-center justify-center shrink-0"
                      style={{ background: '#0F4C3A' }}
                    >
                      {(pc.nome || '?')
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((s: string) => s[0])
                        .join('')
                        .toUpperCase()}
                    </span>
                    <span
                      className="text-[8px] font-bold px-1 rounded shrink-0"
                      style={{ background: '#E9ECEF', color: '#6B6B68' }}
                    >
                      CTR
                    </span>
                    <span className="text-[10px] font-medium truncate" style={{ color: '#1C1B1A' }}>
                      {pc.nome}
                    </span>
                  </span>
                ))}

                <span className="text-[9px] ml-auto shrink-0" style={{ color: '#9A9A96' }}>
                  {1 + parceirosDaTarefa.length} participante
                  {1 + parceirosDaTarefa.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="flex flex-col min-h-[200px]">
                {' '}
                {chatErro && (
                  <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 mb-2">
                    {chatErro}
                  </p>
                )}
                <div className="flex-1 space-y-2 mb-2">
                  {(chatMsgs || []).length === 0 && (
                    <p className="text-[11px] text-gray-400 text-center py-6">
                      Sem mensagens ainda.
                    </p>
                  )}
                  {/* ==========================================================
                        23/11/2026 — ITEM 4 DO DONO: "permitir CRUD aos
                        usuários do grupo admin, mesmo para mensagens
                        enviadas por outros usuários".

                        A coleção `tarefas_chat` JÁ permitia (as 5 regras têm
                        `|| @request.auth.grupo_id.nome = "Admin"`); faltava
                        a interface. Agora, quando o usuário é Admin, cada
                        mensagem ganha Editar e Apagar — de qualquer autor.
                        Quem não é Admin não vê os controles.
                        ========================================================== */}
                  {(chatMsgs || []).map((m: any, i: number) => (
                    <div key={m.id || i} className="text-[11px] group">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="h-4 w-4 rounded-full bg-gray-200 text-gray-700 text-[8px] font-bold flex items-center justify-center">
                          {getIniciais(m.autor || '?')}
                        </span>
                        <span className="font-semibold text-gray-700">{m.autor || '—'}</span>
                        <span className="text-[9px] text-gray-400">
                          {m.created ? String(m.created).slice(11, 16) : ''}
                        </span>
                        {ehAdmin && m.id && (
                          <span className="ml-auto flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => {
                                setEditandoMsgId(m.id)
                                setTextoEdicao(String(m.texto || ''))
                              }}
                              className="text-gray-400 hover:text-[#1B5E20]"
                              title="Editar mensagem (admin)"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => apagarMensagem(m.id)}
                              className="text-gray-400 hover:text-red-600"
                              title="Apagar mensagem (admin)"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        )}
                      </div>
                      {editandoMsgId === m.id ? (
                        <div className="pl-5 space-y-1">
                          <textarea
                            value={textoEdicao}
                            onChange={(e) => setTextoEdicao(e.target.value)}
                            rows={2}
                            className="w-full rounded border border-gray-300 px-2 py-1 text-[11px] bg-white resize-none focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                          />
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => salvarEdicaoMsg(m.id)}
                              disabled={salvandoMsg}
                              className="h-6 px-2 bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-[10px]"
                            >
                              {salvandoMsg ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                'Salvar'
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setEditandoMsgId(null)}
                              className="h-6 px-2 text-[10px]"
                            >
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-gray-600 whitespace-pre-wrap pl-5">{m.texto || ''}</p>
                      )}
                    </div>
                  ))}
                </div>
                {/* ITEM 2a — LISTA DE MENÇÃO DE PARCEIROS/CONTATOS */}
                {menuMencaoAberto && parceirosFiltrados.length > 0 && (
                  <ul
                    id="lista-mencao-parceiros"
                    role="listbox"
                    aria-label="Parceiros e contatos para mencionar"
                    className="mb-1 rounded border overflow-hidden"
                    style={{ borderColor: '#E4E0D8', background: '#FFFFFF' }}
                  >
                    <li
                      className="px-2 py-1 text-[8.5px] font-semibold uppercase tracking-wider"
                      style={{ background: '#FBFAF7', color: '#6B6B68' }}
                    >
                      Parceiros / Contatos
                    </li>
                    {parceirosFiltrados.map((p, i) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={i === indiceMencao}
                          onMouseDown={(ev) => {
                            ev.preventDefault()
                            inserirMencaoParceiro(p)
                          }}
                          className="w-full text-left px-2 py-1 text-[11px] flex items-center gap-1.5"
                          style={{
                            background: i === indiceMencao ? '#EEF4EF' : 'transparent',
                            color: '#1C1B1A',
                          }}
                        >
                          <span
                            className="h-4 w-4 rounded-full text-white text-[7px] font-bold flex items-center justify-center shrink-0"
                            style={{ background: '#0F4C3A' }}
                          >
                            {(p.nome || '?')
                              .split(' ')
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((s: string) => s[0])
                              .join('')
                              .toUpperCase()}
                          </span>
                          <span className="truncate">{p.nome}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-end gap-1.5 shrink-0">
                  <textarea
                    id="campo-mensagem-tarefa"
                    value={textoChat}
                    onChange={(e) => {
                      const val = e.target.value
                      setTextoChat(val)
                      // ITEM 2a: ao digitar "@", abre a lista de parceiros
                      // e vai filtrando pelo que vem depois do arroba.
                      const m = val.match(/@([^\s@]*)$/)
                      if (m) {
                        setFiltroMencao(m[1])
                        setIndiceMencao(0)
                        setMenuMencaoAberto(true)
                      } else {
                        setMenuMencaoAberto(false)
                      }
                    }}
                    onKeyDown={(e) => {
                      // ITEM 2a — navegação da lista de PARCEIROS no "@"
                      if (menuMencaoAberto && e.key === 'ArrowDown') {
                        e.preventDefault()
                        setIndiceMencao((i) =>
                          Math.min(Math.max(0, parceirosFiltrados.length - 1), i + 1),
                        )
                        return
                      }
                      if (menuMencaoAberto && e.key === 'ArrowUp') {
                        e.preventDefault()
                        setIndiceMencao((i) => Math.max(0, i - 1))
                        return
                      }
                      if (
                        menuMencaoAberto &&
                        e.key === 'Enter' &&
                        parceirosFiltrados[indiceMencao]
                      ) {
                        e.preventDefault()
                        inserirMencaoParceiro(parceirosFiltrados[indiceMencao])
                        return
                      }
                      if (menuMencaoAberto && e.key === 'Escape') {
                        e.preventDefault()
                        setMenuMencaoAberto(false)
                        return
                      }
                      if (mencoesAbertas && e.key === 'ArrowDown') {
                        e.preventDefault()
                        if (setMencoesIndice)
                          setMencoesIndice(
                            Math.min((usuariosFiltrados.length || 1) - 1, mencoesIndice + 1),
                          )
                      } else if (mencoesAbertas && e.key === 'ArrowUp') {
                        e.preventDefault()
                        if (setMencoesIndice) setMencoesIndice(Math.max(0, mencoesIndice - 1))
                      } else if (mencoesAbertas && e.key === 'Enter') {
                        e.preventDefault()
                        if (inserirMencao && usuariosFiltrados[mencoesIndice])
                          inserirMencao(usuariosFiltrados[mencoesIndice])
                      } else if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        enviar()
                      }
                    }}
                    rows={2}
                    placeholder="Escreva uma mensagem… (@ para mencionar)"
                    aria-label="Mensagem da tarefa"
                    aria-expanded={menuMencaoAberto}
                    aria-controls="lista-mencao-parceiros"
                    className="flex-1 rounded border border-gray-300 px-2 py-1.5 text-[11px] bg-white resize-none focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/25"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={enviar}
                    disabled={enviandoChat}
                    className="h-8 w-8 p-0 bg-[#1E6B28] hover:bg-[#18561F] text-white shrink-0"
                    title="Enviar"
                    aria-label="Enviar mensagem"
                  >
                    {enviandoChat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* item 2d: CRUD dos status, exclusivo do grupo Admin */}
        {ehAdmin && (
          <StatusTarefasDialog
            aberto={statusAberto}
            aoFechar={() => setStatusAberto(false)}
            aoMudar={() => carregarEtapas()}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
