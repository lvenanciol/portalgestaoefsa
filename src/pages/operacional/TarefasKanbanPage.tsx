import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Kanban,
  Plus,
  Loader2,
  Calendar,
  AlertTriangle,
  X,
  MessageSquare,
  ListChecks,
  Mic,
  Share2,
  Mail,
  Paperclip,
  Trash2,
  Leaf,
  Pencil,
  Copy,
  List,
  Users as UsersIcon,
  FilterX,
  UploadCloud,
  FileText,
  Image as ImageIcon,
  Check,
  Eye,
  Download,
  ChevronDown,
  Repeat,
  Search,
  Inbox,
  Lock,
  Play,
  CheckCircle2,
  MoreHorizontal,
  SlidersHorizontal,
  Link2,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar as CalendarPicker } from '@/components/ui/calendar'
import { TarefasListaView } from '@/components/operacional/TarefasListaView'
import { TarefasCalendarioView } from '@/components/operacional/TarefasCalendarioView'
import { TarefasEnviarPopover } from '@/components/operacional/TarefasEnviarPopover'
import { ParceiroCadastroDialog } from '@/components/operacional/ParceiroCadastroDialog'
import { TarefaDetalheModal } from '@/components/operacional/TarefaDetalheModal'
import { TarefaFormDialog } from '@/components/operacional/TarefaFormDialog'
import { EmpresaIcon, useEmpresaLogos } from '@/components/common/EmpresaIcon'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import { usePermissoes } from '@/hooks/use-permissoes'
import { useFiltroPersistente } from '@/hooks/use-filtro-persistente'
import { usuarioTemVinculoTarefa } from '@/lib/alertas-usuario'
import { useGate } from '@/services/botoes-service'
import { useApp } from '@/context/AppContext'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { limparTextoResponsavel, obterIniciaisResponsavel } from '@/lib/responsavel-utils'
import {
  vincularTarefaAoProjeto,
  desvincularTarefaDeProjeto,
  listarMarcosProjeto,
  MarcoRegistro,
} from '@/services/tarefas-projetos-service'

// Fase 7 (prompt-mestre) — Tarefas: kanban 4 colunas (A Fazer,
// Em Andamento, Bloqueado, Concluído), prioridade P1-P3, subtarefas,
// comentários, vínculo, calendário mensal com criação rápida e widget
// "Compromissos de hoje" + alertas de atraso.

const COLUNAS = [
  { key: 'triagem', label: 'TRIAGEM' },
  { key: 'a_fazer', label: 'A Fazer' },
  { key: 'em_andamento', label: 'Em Andamento' },
  { key: 'bloqueado', label: 'Bloqueado' },
  { key: 'concluido', label: 'Concluído' },
]

const PRIO_COR: Record<string, string> = {
  P1: 'bg-red-100 text-red-700',
  P2: 'bg-amber-100 text-amber-700',
  P3: 'bg-gray-100 text-gray-600',
}

// 18/11/2026 — DATA E HORA NA TELA.
// Antes mostrava só "dd/mm". Quando a tarefa tem horário marcado, exibe
// "dd/mm HH:mm"; sem hora (meia-noite exata), segue só "dd/mm" para não
// poluir o cartão com um horário que ninguém marcou.
const fmtData = (s?: string) => {
  if (!s) return '—'
  const bruto = String(s)
  const d = bruto.slice(0, 10).split('-')
  const dataBR = d.length === 3 ? `${d[2]}/${d[1]}` : bruto
  // 18/11/2026 — DEFEITO CORRIGIDO: tarefas SEM hora (gravadas como
  // "00:00:00.000Z") apareciam como "21:00" do dia anterior em BRT, porque
  // eu convertia a meia-noite UTC para o fuso local. Meia-noite UTC aqui é
  // convenção de "dia inteiro", não um horário — nesse caso mostro só a data.
  // Hora de verdade (ex.: 19:45Z = 16:45 BRT) é convertida normalmente.
  const somenteData = /[T ]00:00(:00)?(\.0+)?Z?$/.test(bruto) || bruto.length === 10
  if (somenteData) return dataBR
  try {
    const dt = new Date(bruto.includes('T') ? bruto : bruto.replace(' ', 'T'))
    if (isNaN(dt.getTime())) return dataBR
    const hh = dt.getHours()
    const mm = dt.getMinutes()
    return `${dataBR} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  } catch {
    return dataBR
  }
}

export default function TarefasKanbanPage() {
  const { user } = useAuth()
  // Grupo do usuário: admin enxerga todas as tarefas; os demais só as suas.
  const { permissoes } = usePermissoes()
  // Gate ÚNICO (módulo + toggle do botão + matriz CRUD) — ver useGate.
  const { podeAcao } = useGate('tarefas')
  const podeNovo = podeAcao('novo')
  const podeEditar = podeAcao('editar')
  const podeExcluir = podeAcao('excluir')
  const grupoUsuario = permissoes?.grupoNome || ''

  // ========================================================================
  // 18/11/2026 — PERMISSÃO POR TAREFA (diretiva do dono)
  //
  //   b) usuário "edita tudo" SOMENTE nas tarefas em que é responsável ou
  //      citado em Parceiros/Contatos — e NUNCA pode excluir;
  //   d) Admin tem permissão total e irrestrita.
  //
  // Antes: `podeEditar`/`podeExcluir` existiam mas NÃO eram passados para a
  // lista, então todo mundo via Editar e Excluir em toda tarefa. A matriz de
  // permissões dizia uma coisa e a tela fazia outra.
  //
  // A régua de "é meu" é a MESMA de usuarioTemVinculoTarefa (parceiro_id ∈
  // parceiros, responsaveis_ids, texto do responsável) — nada de regra nova
  // que divergiria do filtro da lista e do envio por e-mail.
  // ========================================================================
  const usuarioRefTarefa = {
    id: String((user as any)?.id || ''),
    email: String((user as any)?.email || ''),
    name: String((user as any)?.name || ''),
    parceiro_id: String((user as any)?.parceiro_id || ''),
  }
  const souAdmin = grupoUsuario === 'Admin'

  const ehMinhaTarefa = (t: any) => usuarioTemVinculoTarefa(t, usuarioRefTarefa)

  /** pode editar esta tarefa? Admin tudo; demais só as próprias. */
  const podeEditarTarefa = (t: any) => podeEditar && (souAdmin || ehMinhaTarefa(t))

  /** pode excluir esta tarefa? Só Admin — o dono pediu: usuário NÃO exclui. */
  const podeExcluirTarefa = (t: any) => podeExcluir && souAdmin
  const { empresas, selectedCompany } = useApp()
  /* ITEM 3 (14/12/2026): filtros do Kanban de Tarefas lembrados por usuário.
     Antes, sair e voltar reabria a tela em 'todos' — o usuário perdia o
     recorte que tinha montado (empresa, filtro rápido, busca, origem). */
  const usuarioTk = (() => {
    try {
      return String((window as any).__pgeUserEmail || '')
    } catch (_) {
      return ''
    }
  })()
  const [filtroEmpresa, setFiltroEmpresa] = useFiltroPersistente<string>(
    'tarefas.kanban',
    'empresa',
    '__default__',
    usuarioTk,
  )
  const [itens, setItens] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [vista, setVista] = useState<'lista' | 'kanban' | 'calendario'>('kanban')
  const [filtroRapido, setFiltroRapido] = useFiltroPersistente<
    'todos' | 'hoje' | 'semana' | 'atrasadas' | 'minhas'
  >('tarefas.kanban', 'filtroRapido', 'todos', usuarioTk)
  const [buscaTexto, setBuscaTexto] = useFiltroPersistente<string>(
    'tarefas.kanban',
    'busca',
    '',
    usuarioTk,
  )
  const [dialog, setDialog] = useState(false)
  const [editando, setEditando] = useState<any | null>(null)
  const [excluindoTarefa, setExcluindoTarefa] = useState<any | null>(null)
  const [excluindoEmAndamento, setExcluindoEmAndamento] = useState(false)
  const [form, setForm] = useState<any>({})
  const [arquivosNovos, setArquivosNovos] = useState<File[]>([])
  const [anexosExistentes, setAnexosExistentes] = useState<string[]>([])
  const [salvando, setSalvando] = useState(false)
  const [arrastandoTarefa, setArrastandoTarefa] = useState<any | null>(null)
  const [colunaHover, setColunaHover] = useState<string | null>(null)

  // Filtros de cabeçalho: Período da agenda (dataRange), Parceiros & Contatos (multisseleção) e Origem (Prompt 7)
  const [filtroPeriodo, setFiltroPeriodo] = useState<{ from?: Date; to?: Date } | undefined>(
    undefined,
  )
  const [filtroOrigem, setFiltroOrigem] = useFiltroPersistente<
    'todos' | 'projeto' | 'contrato' | 'ata' | 'tarefa' | 'avulsa'
  >('tarefas.kanban', 'origem', 'todos', usuarioTk)
  const [filtroParceiros, setFiltroParceiros] = useState<string[]>([])
  const [parceiros, setParceiros] = useState<any[]>([])
  const [dialogErro, setDialogErro] = useState('')
  const [detalhe, setDetalhe] = useState<any | null>(null)
  const [novoParceiroModalAberto, setNovoParceiroModalAberto] = useState(false)
  const [novoChat, setNovoChat] = useState('')
  // 19/11/2026 — ANEXOS: passa a aceitar VÁRIOS arquivos de uma vez.
  // Antes era um único `File` e cada escolha SUBSTITUÍA a anterior; como o
  // campo `anexo` da coleção tinha maxSelect=1, anexar de novo apagava o
  // primeiro. Agora é lista, e o campo virou multi-arquivo (migração 0139).
  const [chatAnexos, setChatAnexos] = useState<File[]>([])
  // TRAVA DE ENVIO: sem ela, clique repetido (ou Enter + clique) criava a
  // MESMA mensagem várias vezes. Medido no banco: 10 registros idênticos em
  // 7 segundos na tarefa dsoickh5dy7c2yx (17/11 11:28:58 → 11:29:05).
  const [enviandoChat, setEnviandoChat] = useState(false)
  const [chatMsgs, setChatMsgs] = useState<any[]>([])
  const [chatErro, setChatErro] = useState('')
  const [novaSub, setNovaSub] = useState('')
  const [mesRef, setMesRef] = useState(() => new Date().toISOString().slice(0, 7))
  const { obterIconeEmpresa } = useEmpresaLogos()

  // Estados para ação rápida de vincular tarefa a projeto
  const [vincularModalTarefa, setVincularModalTarefa] = useState<any | null>(null)
  const [projetosParaVincular, setProjetosParaVincular] = useState<any[]>([])
  const [projetoVincularId, setProjetoVincularId] = useState('')
  const [marcosParaVincular, setMarcosParaVincular] = useState<MarcoRegistro[]>([])
  const [marcoVincularId, setMarcoVincularId] = useState('')
  const [carregandoMarcosVincular, setCarregandoMarcosVincular] = useState(false)
  const [salvandoVinculo, setSalvandoVinculo] = useState(false)
  const [erroVinculoModal, setErroVinculoModal] = useState('')

  // Estado para desvincular tarefa de projeto
  const [desvincularModalTarefa, setDesvincularModalTarefa] = useState<any | null>(null)
  const [salvandoDesvinculo, setSalvandoDesvinculo] = useState(false)

  const carregar = async () => {
    setLoading(true)
    try {
      const r = await pb.collection('tarefas').getFullList({
        sort: '-created',
        expand: 'projeto_id,marco_id,responsaveis_ids',
      })
      // (11/11/2026) ISOLAMENTO POR USUÁRIO — fail-closed.
      // Antes: getFullList() sem filtro mostrava as tarefas de TODOS os usuários,
      // e a regra do banco era "@request.auth.id != ''" (qualquer logado lê tudo).
      // Agora: só entra na tela a tarefa em que o usuário tem vínculo
      // (responsaveis_ids, parceiros×parceiro_id, texto do responsável ou criador
      // — helper usuarioTemVinculoTarefa, mesma régua do sino e do e-mail).
      // Atenção ao inverso: aqui NÃO se usa "sem responsável = visível" — tarefa
      // sem vínculo aparece apenas para quem a criou (senão vazaria para todos).
      const isAdmin = grupoUsuario === 'Admin'
      const visiveis = isAdmin
        ? (r as any[])
        : (r as any[]).filter((t) =>
            usuarioTemVinculoTarefa(t, {
              id: String((user as any)?.id || ''),
              email: String((user as any)?.email || ''),
              name: String((user as any)?.name || ''),
              parceiro_id: String((user as any)?.parceiro_id || ''),
            }),
          )
      setItens(visiveis)
      setErro('')

      // 14/11/2026 — abrir a tarefa direto pela URL (?tarefa=<id>).
      // O sino de alertas navega para /tarefas?tarefa=<id>; sem isto o usuário
      // caía na lista e tinha de procurar a tarefa à mão.
      try {
        const alvo = new URLSearchParams(window.location.search).get('tarefa')
        if (alvo) {
          const achada = (visiveis as any[]).find((t) => String(t.id) === String(alvo))
          if (achada) {
            setDetalhe(achada)
          }
        }
      } catch (_) {
        /* deep link inválido não quebra a tela */
      }
    } catch (e) {
      setErro(String(e))
    } finally {
      setLoading(false)
    }
  }

  const abrirVincularProjeto = async (tarefa: any) => {
    setVincularModalTarefa(tarefa)
    setProjetoVincularId('')
    setMarcoVincularId('')
    setMarcosParaVincular([])
    setErroVinculoModal('')
    try {
      const projs = await pb.collection('projetos').getFullList({ sort: 'nome' })
      setProjetosParaVincular(projs as any[])
    } catch (err) {
      console.error('Erro ao listar projetos para vincular:', err)
    }
  }

  const handleSelecionarProjetoParaVincular = async (pId: string) => {
    setProjetoVincularId(pId)
    setMarcoVincularId('')
    setErroVinculoModal('')
    if (!pId) {
      setMarcosParaVincular([])
      return
    }
    setCarregandoMarcosVincular(true)
    try {
      const ms = await listarMarcosProjeto(pId)
      setMarcosParaVincular(ms)
    } catch (err) {
      console.error('Erro ao listar marcos do projeto:', err)
      setMarcosParaVincular([])
    } finally {
      setCarregandoMarcosVincular(false)
    }
  }

  const confirmarVinculoProjeto = async () => {
    if (!vincularModalTarefa) return
    if (!projetoVincularId) {
      setErroVinculoModal('Selecione um projeto para continuar.')
      return
    }
    if (!marcoVincularId) {
      setErroVinculoModal('Escolha o marco para concluir o vínculo com o projeto.')
      return
    }

    setSalvandoVinculo(true)
    setErroVinculoModal('')
    try {
      await vincularTarefaAoProjeto({
        tarefaId: vincularModalTarefa.id,
        projetoId: projetoVincularId,
        marcoId: marcoVincularId,
      })
      toast({
        title: 'Tarefa vinculada ao projeto',
        description: 'A tarefa agora faz parte do projeto e conta no cálculo de progresso.',
      })
      const idAtualizado = vincularModalTarefa.id
      setVincularModalTarefa(null)
      await carregar()
      if (detalhe && detalhe.id === idAtualizado) {
        try {
          const upd = await pb.collection('tarefas').getOne(idAtualizado, {
            expand: 'projeto_id,marco_id',
          })
          setDetalhe(upd)
        } catch {
          /* intentionally ignored */
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Falha ao vincular tarefa ao projeto.'
      if (msg.includes('chk_tarefa_marco_obrigatorio') || msg.includes('marco')) {
        setErroVinculoModal('Selecione um marco para esta tarefa.')
      } else if (msg.includes('pertence')) {
        setErroVinculoModal('O marco escolhido não pertence a este projeto. Escolha outro marco.')
      } else if (msg.includes('cancelado')) {
        setErroVinculoModal('Este marco foi cancelado. Escolha um marco ativo.')
      } else {
        setErroVinculoModal(msg)
      }
    } finally {
      setSalvandoVinculo(false)
    }
  }

  const abrirDesvincularProjeto = (tarefa: any) => {
    setDesvincularModalTarefa(tarefa)
  }

  const confirmarDesvinculoProjeto = async () => {
    if (!desvincularModalTarefa) return
    setSalvandoDesvinculo(true)
    try {
      const idAtualizado = desvincularModalTarefa.id
      await desvincularTarefaDeProjeto(desvincularModalTarefa.id)
      toast({
        title: 'Tarefa desvinculada',
        description: 'A tarefa agora é avulsa e deixou de contar no progresso do projeto.',
      })
      setDesvincularModalTarefa(null)
      await carregar()
      if (detalhe && detalhe.id === idAtualizado) {
        try {
          const upd = await pb.collection('tarefas').getOne(idAtualizado, {
            expand: 'projeto_id,marco_id',
          })
          setDetalhe(upd)
        } catch {
          /* intentionally ignored */
        }
      }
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

  useEffect(() => {
    carregar()
  }, [])

  // Empresa ativa para filtro: se não foi trocada manualmente no dropdown local, usa a da sidebar
  const empresaFiltroAtiva = useMemo(() => {
    if (filtroEmpresa !== '__default__') {
      return filtroEmpresa // 'todas' ou id ou nome
    }
    // Default: empresa selecionada na sidebar
    if (selectedCompany) {
      const empSidebar = empresas.find((e) => e.id === selectedCompany)
      return empSidebar?.nome || 'todas'
    }
    return 'todas'
  }, [filtroEmpresa, selectedCompany, empresas])

  // Itens filtrados pela empresa selecionada (ou todas), período da agenda e parceiros/contatos
  const itensFiltrados = useMemo(() => {
    const norm = (s: any) =>
      String(s || '')
        .trim()
        .toLowerCase()

    return itens.filter((t) => {
      // 1. Filtro de Empresa (inclui tratamento para empresa "CPF" e "todas")
      if (empresaFiltroAtiva && empresaFiltroAtiva !== 'todas') {
        if (norm(t.empresa) !== norm(empresaFiltroAtiva)) {
          return false
        }
      }

      // 2. Filtro de Período da Agenda (prazo da tarefa entre from e to)
      if (filtroPeriodo?.from || filtroPeriodo?.to) {
        if (!t.prazo) return false
        const prazoStr = String(t.prazo).slice(0, 10)
        if (filtroPeriodo.from) {
          const fromStr = filtroPeriodo.from.toISOString().slice(0, 10)
          if (prazoStr < fromStr) return false
        }
        if (filtroPeriodo.to) {
          const toStr = filtroPeriodo.to.toISOString().slice(0, 10)
          if (prazoStr > toStr) return false
        }
      }

      // 3. Filtro de Parceiros & Contatos (responsável OU parceiros vinculados)
      if (filtroParceiros.length > 0) {
        let tParceiroIds: string[] = []
        try {
          tParceiroIds = Array.isArray(t.parceiros) ? t.parceiros : JSON.parse(t.parceiros || '[]')
        } catch (_) {
          tParceiroIds = []
        }

        const respTrim = norm(t.responsavel)
        const match = filtroParceiros.some((pid) => {
          if (tParceiroIds.includes(pid)) return true
          const pObj = parceiros.find((p) => p.id === pid)
          if (pObj && pObj.nome && norm(pObj.nome) === respTrim) return true
          return false
        })
        if (!match) return false
      }

      // 4. Filtro de Origem / Vínculo (Prompt 7): Todos | De projeto | De contrato | De ata | Subtarefas | Avulsas
      if (filtroOrigem !== 'todos') {
        const vt = String(t.vinculo_tipo || '')
          .trim()
          .toLowerCase()
        const orig = String(t.origem || '')
          .trim()
          .toLowerCase()
        const ehProjeto = orig === 'projeto' || vt === 'projeto' || !!t.projeto_id

        if (filtroOrigem === 'projeto') {
          if (!ehProjeto) return false
        } else if (filtroOrigem === 'contrato') {
          if (vt !== 'contrato') return false
        } else if (filtroOrigem === 'ata') {
          if (vt !== 'ata') return false
        } else if (filtroOrigem === 'tarefa') {
          if (vt !== 'tarefa') return false
        } else if (filtroOrigem === 'avulsa') {
          // Avulsa: não é projeto, nem contrato, nem ata, nem subtarefa (ou origem='avulsa' sem outros)
          if (ehProjeto || vt === 'contrato' || vt === 'ata' || vt === 'tarefa') {
            return false
          }
        }
      }

      return true
    })
  }, [itens, empresaFiltroAtiva, filtroPeriodo, filtroOrigem, filtroParceiros, parceiros])

  const hoje = new Date().toISOString().slice(0, 10)

  // Início e fim da semana corrente (segunda a domingo)
  const [inicioSemanaStr, fimSemanaStr] = useMemo(() => {
    const d = new Date()
    const day = d.getDay()
    const diffToSegunda = (day + 6) % 7
    const seg = new Date(d)
    seg.setDate(d.getDate() - diffToSegunda)
    const dom = new Date(seg)
    dom.setDate(seg.getDate() + 6)
    return [seg.toISOString().slice(0, 10), dom.toISOString().slice(0, 10)]
  }, [])

  // Contadores globais do conjunto filtrado por empresa / período
  const contadores = useMemo(() => {
    const totalHoje = itensFiltrados.filter(
      (t) => t.prazo && String(t.prazo).slice(0, 10) === hoje,
    ).length
    const totalAtrasadas = itensFiltrados.filter(
      (t) => t.status_kanban !== 'concluido' && t.prazo && String(t.prazo).slice(0, 10) < hoje,
    ).length
    const totalSemResp = itensFiltrados.filter(
      (t) => !t.responsavel || !String(t.responsavel).trim(),
    ).length
    const totalEmAndamento = itensFiltrados.filter((t) => t.status_kanban === 'em_andamento').length
    // 14/11/2026: contador da SEMANA (prazo entre segunda e domingo da semana
    // corrente) — o link "Semana" na faixa precisa do número.
    const totalSemana = itensFiltrados.filter((t) => {
      const p = t.prazo ? String(t.prazo).slice(0, 10) : ''
      return !!p && p >= inicioSemanaStr && p <= fimSemanaStr
    }).length

    return {
      hoje: totalHoje,
      semana: totalSemana,
      atrasadas: totalAtrasadas,
      semResponsavel: totalSemResp,
      emAndamento: totalEmAndamento,
    }
  }, [itensFiltrados, hoje, inicioSemanaStr, fimSemanaStr])

  // Itens para a lista após aplicar busca por texto e filtro rápido
  const itensLista = useMemo(() => {
    // Normalização para busca insensível a maiúsculas e acentuação
    const norm = (s: any) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()

    const q = norm(buscaTexto)

    return itensFiltrados.filter((t) => {
      // Filtro de busca por conteúdo da tarefa em tempo real
      if (q) {
        // Nomes de parceiros vinculados
        let parceirosNomes = ''
        try {
          const pIds = Array.isArray(t.parceiros) ? t.parceiros : JSON.parse(t.parceiros || '[]')
          if (Array.isArray(pIds) && pIds.length > 0) {
            parceirosNomes = parceiros
              .filter((p) => pIds.includes(p.id))
              .map((p) => p.nome || '')
              .join(' ')
          }
        } catch (_) {
          parceirosNomes = ''
        }

        // Subtarefas textuais — inclui o TEXTO e o RESPONSÁVEL de cada uma,
        // para que buscar o nome de quem toca a subtarefa também encontre a
        // tarefa-mãe.
        let subtarefasTexto = ''
        try {
          const subs = Array.isArray(t.subtarefas) ? t.subtarefas : JSON.parse(t.subtarefas || '[]')
          if (Array.isArray(subs)) {
            subtarefasTexto = subs
              .map((s: any) =>
                typeof s === 'string'
                  ? s
                  : [s?.t, s?.responsavel, s?.resp, s?.nome].filter(Boolean).join(' '),
              )
              .join(' ')
          }
        } catch (_) {
          subtarefasTexto = ''
        }

        // Projeto/marco e responsáveis já vêm EXPANDIDOS da API
        // (expand=projeto_id,marco_id,responsaveis_ids), então leio do expand
        // em vez de manter listas espelho aqui.
        let projetoTxt = ''
        try {
          const exp = (t as any).expand || {}
          if (exp.projeto_id?.nome) projetoTxt += ' ' + exp.projeto_id.nome
          if (exp.marco_id?.nome) projetoTxt += ' ' + exp.marco_id.nome
        } catch (_) {
          projetoTxt = ''
        }

        // responsaveis_ids: nome e e-mail de cada usuário vinculado —
        // buscar "Lorena" acha a tarefa mesmo que o campo `responsavel`
        // (texto) traga outro formato.
        let responsaveisTxt = ''
        try {
          const expResp = (t as any).expand?.responsaveis_ids
          if (Array.isArray(expResp)) {
            responsaveisTxt = expResp
              .map((u: any) => [u?.name, u?.email].filter(Boolean).join(' '))
              .join(' ')
          }
        } catch (_) {
          responsaveisTxt = ''
        }

        // Labels amigáveis de prioridade e status
        const prioCode =
          t.prioridade_p ||
          (t.prioridade === 'alta' ? 'P1' : t.prioridade === 'baixa' ? 'P3' : 'P2')
        const prioExtenso =
          prioCode === 'P1' ? 'alta p1 urgente' : prioCode === 'P3' ? 'baixa p3' : 'normal media p2'

        const statusKanban = t.status_kanban || 'triagem'
        const statusExtenso =
          statusKanban === 'triagem'
            ? 'triagem nova'
            : statusKanban === 'a_fazer'
              ? 'a fazer afazer pendente'
              : statusKanban === 'em_andamento'
                ? 'em andamento andamento'
                : statusKanban === 'bloqueado'
                  ? 'bloqueado impedimento'
                  : 'concluido concluida finalizado'

        // =================================================================
        // 18/11/2026 — SEPARAÇÃO ENTRE TEXTO LIVRE E NOME DE PESSOA.
        //
        // DEFEITO RELATADO: buscar "André" listava mais tarefas do que o
        // popover do botão enviar. CAUSA: a busca usava `includes()`, e
        // "alexandre" CONTÉM "andre" — então as 6 tarefas do Alexandre
        // entravam junto com a única do André (7 no total). O popover mostra
        // certo porque agrupa por pessoa.
        //
        // CORREÇÃO: em campos de PESSOA (responsável, parceiros, responsáveis
        // vinculados) o termo precisa casar com o INÍCIO de uma palavra. Assim
        // "andre" acha "André" e não acha "Alexandre"; e "andr" continua
        // achando "André" (busca por prefixo preservada).
        // Em texto livre (título, descrição) o `includes` permanece — ali
        // procurar no meio da palavra é o comportamento desejado.
        // =================================================================
        const conteudoLivre = norm(
          [
            t.titulo,
            t.descricao,
            t.empresa,
            t.vinculo_tipo,
            t.vinculo_id,
            t.recorrencia,
            t.criado_por,
            subtarefasTexto,
            projetoTxt,
            prioCode,
            prioExtenso,
            statusKanban,
            statusExtenso,
          ]
            .filter(Boolean)
            .join(' '),
        )

        const conteudoPessoa = norm(
          [t.responsavel, parceirosNomes, responsaveisTxt].filter(Boolean).join(' '),
        )

        const palavrasPessoa = conteudoPessoa.split(/\s+/).filter(Boolean)

        const termos = q.split(/\s+/).filter(Boolean)
        const matchTodos = termos.every((termo) => {
          if (conteudoLivre.includes(termo)) return true
          // nome de pessoa: só no início da palavra
          return palavrasPessoa.some((w) => w.startsWith(termo))
        })
        if (!matchTodos) return false
      }

      // Filtro rápido
      const prazoStr = t.prazo ? String(t.prazo).slice(0, 10) : ''
      if (filtroRapido === 'hoje') {
        if (prazoStr !== hoje) return false
      } else if (filtroRapido === 'semana') {
        if (!prazoStr || prazoStr < inicioSemanaStr || prazoStr > fimSemanaStr) return false
      } else if (filtroRapido === 'atrasadas') {
        if (!prazoStr || prazoStr >= hoje || t.status_kanban === 'concluido') return false
      } else if (filtroRapido === 'minhas') {
        if (
          !usuarioTemVinculoTarefa(t, {
            id: String(user?.id || ''),
            email: String(user?.email || ''),
            name: String(user?.name || ''),
            parceiro_id: String((user as any)?.parceiro_id || ''),
          })
        )
          return false
      }

      return true
    })
  }, [
    itensFiltrados,
    buscaTexto,
    filtroRapido,
    hoje,
    inicioSemanaStr,
    fimSemanaStr,
    user,
    parceiros,
  ])

  const atrasadas = itensFiltrados.filter(
    (t) => t.status_kanban !== 'concluido' && t.prazo && String(t.prazo).slice(0, 10) < hoje,
  )
  const deHoje = itensFiltrados.filter((t) => t.prazo && String(t.prazo).slice(0, 10) === hoje)

  // T2: abre o detalhe e carrega o histórico (chat)
  const abrirDetalhe = (t: any) => {
    setDetalhe(t)
    carregarChat(t.id)
  }

  // ------------------------------------------------------------------
  // 18/11/2026 — (a) e (e) da diretiva da tela de tarefas:
  //   (a) Prioridade vira DROPDOWN na lista  → precisa gravar
  //   (e) Recorrência vira COLUNA            → precisa gravar
  //
  // Seguem o MESMO padrão do `mover` (status): atualização otimista no
  // estado para a tela reagir na hora e, em caso de falha, o item volta ao
  // valor anterior com o erro exposto — nunca deixa a tela mentindo.
  // ------------------------------------------------------------------
  const alterarPrioridade = async (t: any, novaPrioridade: string) => {
    const anterior = String(t.prioridade_p || 'P2')
    if (anterior === novaPrioridade) return

    setItens((prev) =>
      prev.map((item) => (item.id === t.id ? { ...item, prioridade_p: novaPrioridade } : item)),
    )

    try {
      await pb.collection('tarefas').update(t.id, { prioridade_p: novaPrioridade })
      await carregar()
    } catch (e: any) {
      // desfaz a mudança otimista
      setItens((prev) =>
        prev.map((item) => (item.id === t.id ? { ...item, prioridade_p: anterior } : item)),
      )
      setErro(
        'Falha ao alterar prioridade: ' + String(e?.response?.data?.message || e?.message || e),
      )
    }
  }

  const alterarRecorrencia = async (t: any, nova: string) => {
    const anterior = String(t.recorrencia || 'Nenhuma')
    if (anterior === nova) return

    setItens((prev) =>
      prev.map((item) => (item.id === t.id ? { ...item, recorrencia: nova } : item)),
    )

    try {
      await pb.collection('tarefas').update(t.id, { recorrencia: nova })
      await carregar()
    } catch (e: any) {
      setItens((prev) =>
        prev.map((item) => (item.id === t.id ? { ...item, recorrencia: anterior } : item)),
      )
      setErro(
        'Falha ao alterar recorrência: ' + String(e?.response?.data?.message || e?.message || e),
      )
    }
  }

  const mover = async (t: any, novo: string) => {
    // Atualização otimista imediata para que contadores e colunas reajam na hora
    const statusAntigo = t.status_kanban || 'triagem'
    if (statusAntigo === novo) return

    setItens((prev) =>
      prev.map((item) =>
        item.id === t.id
          ? {
              ...item,
              status_kanban: novo,
              status:
                novo === 'concluido'
                  ? 'concluida'
                  : novo === 'em_andamento'
                    ? 'em_andamento'
                    : 'pendente',
            }
          : item,
      ),
    )

    // =====================================================================
    // 18/11/2026 — LENTIDÃO AO TROCAR STATUS.
    //
    // CAUSA 1 (servidor): o PATCH levava ~7 s porque o hook de notificação
    // enviava e-mail SÍNCRONO a cada alteração. Corrigido no hook (subtarefa
    // e anexo não disparam mais e-mail).
    //
    // CAUSA 2 (tela): aqui havia `await carregar()` — a RECARGA DA PÁGINA
    // INTEIRA (setLoading(true) → getFullList → remount da lista). O usuário
    // já viu o cartão mudar de coluna (update otimista acima) e então a tela
    // inteira piscava e travava esperando rede de novo.
    //
    // Agora: nada de recarregar. O estado já está correto otimisticamente.
    // Só em caso de ERRO voltamos ao estado do servidor para não mentir.
    // =====================================================================
    // 18/11/2026 — NÃO ESPERAR O ENVIO DO E-MAIL.
    //
    // MEDIDO no log de produção: `SMTP levou 3160ms (total no hook: 3160ms)`
    // — 100% do tempo do PATCH é o envio do e-mail de notificação, que é
    // síncrono no servidor e não tem fila assíncrona neste JSVM
    // (`$app.onTerminate()` não tem `.add`).
    //
    // Como o email é uma consequência — e não parte do dado que o usuário
    // está mudando — o clique não deve esperar por ele. Disparamos o update
    // e seguimos: o cartão já mudou de coluna pelo update otimista acima.
    //
    // Em caso de falha REAL do save, o estado volta (reload) e o erro aparece.
    pb.collection('tarefas')
      .update(t.id, {
        status_kanban: novo,
        status:
          novo === 'concluido'
            ? 'concluida'
            : novo === 'em_andamento'
              ? 'em_andamento'
              : 'pendente',
      })
      .catch((e) => {
        setErro('Não foi possível mudar o status: ' + String(e))
        void carregar()
      })
  }

  /**
   * PADRÃO `a_fazer`, NUNCA `triagem` — correção 10/12/2026
   * ======================================================
   * O usuário Lucas tentou criar uma tarefa e recebeu
   * "Erro ao salvar tarefa · Falha ao salvar tarefa: Failed to create record."
   *
   * CAUSA: o botão "Nova tarefa" abria o formulário com
   * `statusPadrao = 'triagem'`. O hook `tarefas_sem_triagem.js` APAGA toda
   * tarefa criada em triagem — é ordem explícita do dono ("tarefas criadas
   * com status = triagem devem ser excluídas incondicionalmente").
   *
   * Sequência medida em produção:
   *   1. POST /api/collections/tarefas/records → 200 (criou)
   *   2. hook onRecordAfterCreateSuccess → DELETE da tarefa
   *   3. a tela segue e falha ao ler/atualizar o registro que sumiu
   *   → o usuário vê "Failed to create record."
   *
   * Ou seja: não era permissão nem validação. A tarefa era criada e
   * destruída em milissegundos.
   *
   * Agora o padrão é `a_fazer`. Quem clica no "+" de uma coluna continua
   * recebendo o status daquela coluna (inclusive triagem, se quiser, ciente
   * de que é descartada).
   */
  const abrirNova = (statusPadrao: string = 'a_fazer') => {
    setForm({
      titulo: '',
      responsavel: '',
      prazo: '',
      recorrencia: 'Nenhuma',
      prioridade_p: 'P2',
      status_kanban: statusPadrao,
      descricao: '',
      vinculo_tipo: '',
      vinculo_id: '',
      empresa: empresaFiltroAtiva !== 'todas' ? empresaFiltroAtiva : '',
      parceiro_ids: [],
      subtarefas: [],
    })
    setArquivosNovos([])
    setAnexosExistentes([])
    setDialogErro('')
    setEditando(null)
    setDialog(true)
  }

  const abrirEditar = (t: any) => {
    let parceiroIds: string[] = []
    try {
      parceiroIds = Array.isArray(t.parceiros) ? t.parceiros : JSON.parse(t.parceiros || '[]')
    } catch (_) {
      parceiroIds = []
    }
    const listaExistente: string[] = Array.isArray(t.anexos) ? t.anexos : t.anexos ? [t.anexos] : []
    setForm({
      titulo: t.titulo || '',
      responsavel: t.responsavel || '',
      // 18/11/2026 — devolve "AAAA-MM-DDTHH:mm" para o datetime-local,
      // preservando a hora gravada. Antes cortava em slice(0,10) e a hora
      // sumia ao reabrir a tarefa para edição.
      prazo: (() => {
        if (!t.prazo) return ''
        const s = String(t.prazo)
        // A data vem do backend em UTC ("2026-11-19T14:30:00.000Z" ou com
        // espaço). Converte para o fuso do usuário antes de mostrar, senão a
        // hora aparece deslocada.
        const d = new Date(s.replace(' ', 'T'))
        if (isNaN(d.getTime())) return s.slice(0, 10)
        const p = (n: number) => String(n).padStart(2, '0')
        const iso =
          d.getFullYear() +
          '-' +
          p(d.getMonth() + 1) +
          '-' +
          p(d.getDate()) +
          'T' +
          p(d.getHours()) +
          ':' +
          p(d.getMinutes())
        // meia-noite exata = tarefa de dia inteiro: mostra só a data
        return iso.endsWith('T00:00') ? iso.slice(0, 10) : iso
      })(),
      recorrencia: t.recorrencia || 'Nenhuma',
      prioridade_p:
        t.prioridade_p || (t.prioridade === 'alta' ? 'P1' : t.prioridade === 'baixa' ? 'P3' : 'P2'),
      status_kanban:
        t.status_kanban ||
        (t.status === 'concluida'
          ? 'concluido'
          : t.status === 'em_andamento'
            ? 'em_andamento'
            : 'triagem'),
      descricao: t.descricao || '',
      vinculo_tipo: t.vinculo_tipo || '',
      vinculo_id: t.vinculo_id || '',
      empresa: t.empresa || '',
      parceiro_ids: parceiroIds,
    })
    setArquivosNovos([])
    setAnexosExistentes(listaExistente)
    setDialogErro('')
    setEditando(t)
    setDetalhe(null)
    setDialog(true)
  }

  // T2a: abertura de chamado por ÁUDIO — Web Speech API com fallback gracioso MediaRecorder
  const [ouvindo, setOuvindo] = useState(false)
  const [processandoAudio, setProcessandoAudio] = useState(false)
  const [transcricao, setTranscricao] = useState('')
  const [estruturando, setEstruturando] = useState(false)
  const recRef = useRef<any>(null)
  const mediaRecRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const mediaChunksRef = useRef<Blob[]>([])

  /**
   * SÓ CADASTRO MANUAL — TASK a, 13/12/2026
   * ======================================
   * O DONO: "na tela tarefas ... não deve-se listar parceiros existentes no
   * banco ERP Sankhya Casafruti nem Extrafruti ... somente os cadastrados
   * manualmente no app".
   *
   * DEFEITO MEDIDO (print do dono, 13/12 18:29): o dropdown de Responsável
   * listava "001 - MARIZ E BARROS", "002 - ADM RJ" — lojas vindas do TGFPAR.
   *
   * CAUSA: esta função era `getFullList({ sort: 'nome', filter: 'ativo = true' })`
   * — filtrava por ATIVO, nunca por origem. A coleção `parceiros` tem 3.848
   * fornecedores do Sankhya (`codparc` preenchido) e 26 do cadastro manual
   * (`codparc` = 0/null). Sem o filtro, os 3.848 entravam no seletor.
   *
   * O filtro é o MESMO de `ParceirosPage` (`FILTRO_SO_MANUAIS`, 11/12):
   * `codparc = 0 || codparc = null`. Roda no SERVIDOR: baixar 3.848 registros
   * para descartar 3.848 é caro e inútil.
   */
  const carregarParceiros = async () => {
    try {
      const r = await pb.collection('parceiros').getFullList({
        sort: 'nome',
        filter: '(codparc = 0 || codparc = null) && ativo = true',
      })
      setParceiros(r as any[])
    } catch (_) {
      setParceiros([])
    }
  }

  useEffect(() => {
    carregarParceiros()
  }, [])

  const confirmarExclusao = async () => {
    if (!excluindoTarefa) return
    // 18/11/2026 — trava de exclusão (diretiva do dono, item b): usuário NÃO
    // exclui tarefa; só Admin. A checagem fica AQUI também, e não só no botão,
    // porque o handler pode ser alcançado pelo diálogo já aberto.
    if (!podeExcluirTarefa(excluindoTarefa)) {
      setExcluindoTarefa(null)
      setErro('Apenas o administrador pode excluir tarefas.')
      return
    }
    setExcluindoEmAndamento(true)
    try {
      await pb.collection('tarefas').delete(excluindoTarefa.id)
      setExcluindoTarefa(null)
      if (detalhe && detalhe.id === excluindoTarefa.id) {
        setDetalhe(null)
      }
      await carregar()
    } catch (e) {
      setErro('Falha ao excluir tarefa: ' + String(e))
    } finally {
      setExcluindoEmAndamento(false)
    }
  }

  const pararOuvir = () => {
    try {
      if (recRef.current) {
        recRef.current.onend = null
        recRef.current.onerror = null
        recRef.current.stop()
      }
    } catch (_) {
      /* noop */
    }
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop()
      }
    } catch (_) {
      /* noop */
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }
    setOuvindo(false)
  }

  // Cleanup de gravação ao desmontar ou fechar diálogo
  useEffect(() => {
    return () => {
      pararOuvir()
    }
  }, [])

  const transcreverAudioBlob = async (blob: Blob) => {
    setProcessandoAudio(true)
    try {
      // Converte Blob para base64
      const reader = new FileReader()
      const base64Promise = new Promise<string>((resolve, reject) => {
        reader.onloadend = () => {
          const res = reader.result as string
          const b64 = res.split(',')[1] || ''
          resolve(b64)
        }
        reader.onerror = reject
      })
      reader.readAsDataURL(blob)
      const b64 = await base64Promise

      const mime = blob.type || 'audio/webm'
      const r = (await pb.send('/backend/v1/ia/transcrever', {
        method: 'POST',
        body: JSON.stringify({ audio_base64: b64, mime }),
      })) as any
      const texto = r.texto || r.transcricao || ''
      if (texto) {
        setTranscricao((prev) => (prev ? prev + ' ' + texto : texto).trim())
        toast({
          title: 'Áudio transcrito com sucesso',
          description: 'Clique em "Preencher com IA" para organizar os campos da tarefa.',
        })
      } else {
        toast({
          title: 'Transcrição vazia',
          description: 'A IA não identificou fala clara no áudio gravado. Tente novamente.',
          variant: 'destructive',
        })
      }
    } catch (e: any) {
      const msg = String(e?.message || e || 'Erro ao transcrever')
      toast({
        title: 'Falha na transcrição do áudio',
        description: msg.includes('GEMINI_API_KEY')
          ? 'Chave de IA para transcrição não configurada. Use o reconhecimento nativo do Chrome ou digite o texto.'
          : 'Não foi possível transcrever o áudio gravado.',
        variant: 'destructive',
      })
    } finally {
      setProcessandoAudio(false)
    }
  }

  const iniciarGravacaoMediaRecorder = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast({
        title: 'Microfone indisponível',
        description:
          'Seu navegador não possui suporte a captura de áudio ou a página não está em contexto seguro (HTTPS).',
        variant: 'destructive',
      })
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStreamRef.current = stream
      const mr = new MediaRecorder(stream)
      mediaChunksRef.current = []

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          mediaChunksRef.current.push(ev.data)
        }
      }

      mr.onstop = async () => {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop())
          mediaStreamRef.current = null
        }
        const mime = mr.mimeType || 'audio/webm'
        const audioBlob = new Blob(mediaChunksRef.current, { type: mime })
        if (audioBlob.size > 0) {
          await transcreverAudioBlob(audioBlob)
        }
      }

      mr.onerror = (ev: any) => {
        setOuvindo(false)
        toast({
          title: 'Erro na gravação',
          description: String(ev?.error || 'Falha no gravador de áudio.'),
          variant: 'destructive',
        })
      }

      mr.start()
      mediaRecRef.current = mr
      setOuvindo(true)
      toast({
        title: 'Gravando áudio...',
        description: 'Fale sua tarefa. Ao terminar, clique em "Parar" para transcrever.',
      })
    } catch (err: any) {
      const name = err?.name || ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        toast({
          title: 'Permissão de microfone negada',
          description:
            'Permita o acesso ao microfone nas permissões do navegador (ícone de cadeado na barra de endereços).',
          variant: 'destructive',
        })
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        toast({
          title: 'Nenhum microfone encontrado',
          description: 'Conecte um microfone ao dispositivo para gravar.',
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Erro ao acessar microfone',
          description: String(err?.message || err),
          variant: 'destructive',
        })
      }
    }
  }

  const toggleOuvir = async () => {
    // Se já estiver gravando, para a gravação
    if (ouvindo) {
      pararOuvir()
      return
    }

    // Limpa transcrição anterior para nova gravação
    setTranscricao('')

    const SR =
      (typeof window !== 'undefined' &&
        ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) ||
      null

    // Caminho 1: Web Speech API suportada
    if (SR) {
      // Solicita permissão prévia explícita no getUserMedia para dar feedback claro se for negada
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          const probeStream = await navigator.mediaDevices.getUserMedia({ audio: true })
          probeStream.getTracks().forEach((t) => t.stop())
        } catch (err: any) {
          const name = err?.name || ''
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            toast({
              title: 'Permissão de microfone negada',
              description:
                'Permita o acesso ao microfone nas configurações do navegador (ícone de cadeado na barra de endereços).',
              variant: 'destructive',
            })
            return
          }
          if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            toast({
              title: 'Nenhum microfone encontrado',
              description: 'Conecte um microfone para gravar.',
              variant: 'destructive',
            })
            return
          }
          // Outros erros: prossegue para tentar SR diretamente
        }
      }

      try {
        const rec = new SR()
        rec.lang = 'pt-BR'
        rec.continuous = true
        rec.interimResults = true

        rec.onstart = () => {
          setOuvindo(true)
          toast({
            title: 'Gravando voz...',
            description: 'Fale sua tarefa. O texto será reconhecido automaticamente.',
          })
        }

        rec.onresult = (ev: any) => {
          let tFinal = ''
          let tInterim = ''
          for (let i = 0; i < ev.results.length; i++) {
            const item = ev.results[i]
            if (item.isFinal) {
              tFinal += item[0].transcript + ' '
            } else {
              tInterim += item[0].transcript + ' '
            }
          }
          const total = (tFinal + tInterim).trim()
          if (total) {
            setTranscricao(total)
          }
        }

        rec.onerror = (ev: any) => {
          const errCode = ev.error || ''
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            toast({
              title: 'Permissão de microfone negada',
              description:
                'O acesso ao microfone foi negado. Habilite nas configurações do navegador.',
              variant: 'destructive',
            })
          } else if (errCode === 'no-speech') {
            // Silêncio temporário — não é erro fatal, apenas notifica se fechar
          } else if (errCode === 'network') {
            toast({
              title: 'Erro de conexão no reconhecimento de voz',
              description:
                'O serviço de reconhecimento do navegador não conseguiu se conectar. Tentando gravador de áudio...',
              variant: 'destructive',
            })
            // Fallback para gravação via MediaRecorder
            pararOuvir()
            iniciarGravacaoMediaRecorder()
            return
          } else {
            toast({
              title: 'Erro no reconhecimento de voz',
              description: `Código: ${errCode || 'desconhecido'}.`,
              variant: 'destructive',
            })
          }
          setOuvindo(false)
        }

        rec.onend = () => {
          setOuvindo(false)
        }

        recRef.current = rec
        rec.start()
        return
      } catch (err: any) {
        // Falha ao instanciar ou iniciar Web Speech API: tenta MediaRecorder
        console.warn('SpeechRecognition falhou ao iniciar, usando fallback MediaRecorder:', err)
      }
    }

    // Caminho 2: Fallback gracioso com MediaRecorder + backend de transcrição
    if (typeof MediaRecorder !== 'undefined') {
      await iniciarGravacaoMediaRecorder()
      return
    }

    // Caminho 3: Nenhuma API de áudio suportada
    toast({
      title: 'Navegador incompatível',
      description:
        'Seu navegador não suporta Web Speech API nem gravação de mídia. Recomendamos o Google Chrome, Edge ou Safari atualizados.',
      variant: 'destructive',
    })
  }

  const estruturarVoz = async () => {
    if (!transcricao.trim()) return
    setEstruturando(true)
    try {
      const r = (await pb.send('/backend/v1/ia/estruturar-voz', {
        method: 'POST',
        body: JSON.stringify({ alvo: 'tarefa', texto: transcricao }),
      })) as any
      const e = r.estrutura || {}
      setForm((f: any) => ({
        ...f,
        titulo: e.titulo || f.titulo,
        descricao: e.descricao || f.descricao,
        responsavel: e.responsavel || f.responsavel,
        prazo: e.prazo || f.prazo,
        prioridade_p: e.prioridade_p || f.prioridade_p,
        empresa: e.empresa || f.empresa,
      }))
      setErro('')
    } catch (e) {
      setErro(String(e))
    } finally {
      setEstruturando(false)
    }
  }

  /**
   * DUPLICAR TAREFA — item b (08/12/2026)
   * =====================================
   * O DONO: "incluir ação no ícone '…' para duplicar uma tarefa de qualquer
   * etapa atual, solicitando recorrência, data de início e término".
   *
   * O diálogo pede os três dados e cria a cópia com:
   *   · mesmo título/responsável/descrição/prioridade/empresa da original;
   *   · a MESMA etapa (status_kanban) — "de qualquer etapa atual";
   *   · prazo = data de INÍCIO informada;
   *   · recorrência informada;
   *   · sem anexos, sem requisitos confirmados, sem histórico — é uma tarefa
   *     NOVA, não um clone do que já foi executado.
   *
   * Quando a recorrência é semanal/mensal e há data de término, as ocorrências
   * são criadas em sequência (uma por período), cada uma em aberto.
   */
  const [duplicando, setDuplicando] = useState<any | null>(null)
  const [dupRec, setDupRec] = useState('Nenhuma')
  const [dupIni, setDupIni] = useState('')
  const [dupFim, setDupFim] = useState('')
  const [dupSalvando, setDupSalvando] = useState(false)
  const [dupErro, setDupErro] = useState('')

  const abrirDuplicar = (t: any) => {
    setDupErro('')
    setDuplicando(t)
    setDupRec(t.recorrencia || 'Nenhuma')
    const hoje = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    setDupIni(hoje.getFullYear() + '-' + p(hoje.getMonth() + 1) + '-' + p(hoje.getDate()))
    setDupFim('')
  }

  /** datas das ocorrências entre início e fim, conforme a recorrência */
  const ocorrenciasDuplicar = (): string[] => {
    if (!dupIni) return []
    const soData = (s: string) => s.slice(0, 10)
    const ini = soData(dupIni)
    const fim = dupFim ? soData(dupFim) : ini
    const lista: string[] = []
    const d = new Date(ini + 'T12:00:00')
    const limite = new Date(fim + 'T12:00:00')
    if (isNaN(d.getTime()) || isNaN(limite.getTime())) return [ini]
    let guarda = 0
    while (d <= limite && guarda < 120) {
      const p = (n: number) => String(n).padStart(2, '0')
      lista.push(d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()))
      if (dupRec === 'Diária') d.setDate(d.getDate() + 1)
      else if (dupRec === 'Semanal') d.setDate(d.getDate() + 7)
      else if (dupRec === 'Mensal') d.setMonth(d.getMonth() + 1)
      else if (dupRec === 'Anual') d.setFullYear(d.getFullYear() + 1)
      else break
      guarda++
    }
    return lista.length ? lista : [ini]
  }

  const confirmarDuplicar = async () => {
    if (!duplicando) return
    setDupErro('')
    if (!dupIni) {
      setDupErro('Informe a data de início.')
      return
    }
    if (dupFim && dupFim < dupIni) {
      setDupErro('A data de término não pode ser anterior à de início.')
      return
    }
    setDupSalvando(true)
    try {
      const datas = ocorrenciasDuplicar()
      for (const data of datas) {
        await pb.collection('tarefas').create({
          titulo: duplicando.titulo,
          descricao: duplicando.descricao || '',
          responsavel: duplicando.responsavel || '',
          /* mesma etapa da original — "de qualquer etapa atual" */
          status_kanban: duplicando.status_kanban || 'a_fazer',
          status:
            duplicando.status_kanban === 'concluido'
              ? 'concluida'
              : duplicando.status_kanban === 'em_andamento'
                ? 'em_andamento'
                : 'pendente',
          prioridade: duplicando.prioridade || 'media',
          prioridade_p: duplicando.prioridade_p || 'P2',
          empresa: duplicando.empresa || '',
          recorrencia: dupRec,
          /* `prazo` guarda instante: ao meio-dia evita virada de dia por fuso */
          prazo: data + 'T12:00:00.000Z',
          parceiros: duplicando.parceiros || [],
        })
      }
      setDuplicando(null)
      await carregar()
      setDupErro('')
    } catch (e: any) {
      /**
       * MOSTRAR A CAUSA REAL — 08/12/2026
       * ==================================
       * O dono viu apenas "Something went wrong." — mensagem genérica do
       * PocketBase que esconde a validação do campo. Sem o campo e o motivo,
       * eu ficava adivinhando.
       *
       * O SDK expõe `e.response.data`: um objeto { campo: { message } }. Aqui
       * ele vira texto legível e vai também para o console, para o print
       * seguinte já trazer a causa.
       */
      const partes: string[] = []
      try {
        const dados = (e && e.response && e.response.data) || e?.data || null
        if (dados && typeof dados === 'object') {
          for (const campo of Object.keys(dados)) {
            const v = (dados as any)[campo]
            if (v && typeof v === 'object' && v.message) {
              partes.push(`${campo}: ${v.message}`)
            } else if (typeof v === 'string') {
              partes.push(`${campo}: ${v}`)
            }
          }
        }
      } catch (_e2) {
        /* o corpo do erro pode não ter o formato esperado — cai no texto abaixo */
      }
      const texto =
        partes.length > 0 ? partes.join(' · ') : String(e?.message || e || 'Falha ao duplicar')
      // eslint-disable-next-line no-console
      console.error('[duplicar] falhou', e?.status, e?.response?.data || e?.data, e)
      setDupErro(texto)
    } finally {
      setDupSalvando(false)
    }
  }

  // T2c: compartilhar tarefa com parceiro
  const [compartilhar, setCompartilhar] = useState<any | null>(null) // {tarefa, parceiros[]}
  const compartilharTarefa = async (tarefa: any, canal: string) => {
    const pid = compartilhar?.parceiroId
    if (!pid) return
    try {
      const r = (await pb.send('/backend/v1/tarefas/compartilhar', {
        method: 'POST',
        body: JSON.stringify({ canal, parceiro_id: pid, tarefa_id: tarefa.id }),
      })) as any
      if (r.canal === 'whatsapp' && r.link) {
        window.open(r.link, '_blank')
      } else if (r.ok) {
        setErro('')
        alert('Tarefa enviada por e-mail ao parceiro.')
      }
      setCompartilhar(null)
    } catch (e) {
      setErro(String(e))
    }
  }

  const abrirCompartilhar = (t: any) => {
    // parceiros vinculados à tarefa (ids em t.parceiros JSONB)
    let ids: string[] = []
    try {
      ids = Array.isArray(t.parceiros) ? t.parceiros : JSON.parse(t.parceiros || '[]')
    } catch (_) {
      ids = []
    }
    const vinc = parceiros.filter((p) => ids.includes(p.id))
    if (vinc.length === 0) {
      setErro('Tarefa sem parceiro vinculado — edite a tarefa e vincule um parceiro/contato.')
      return
    }
    setCompartilhar({ tarefa: t, parceiros: vinc, parceiroId: vinc[0]?.id })
  }

  const salvar = async (isRascunho = false, fraseCapturaIa?: string) => {
    setDialogErro('')
    // Validação de título
    if (!form.titulo || !form.titulo.trim()) {
      setDialogErro('Por favor, informe o título da tarefa.')
      toast({
        title: 'Título obrigatório',
        description: 'Preencha o campo Título antes de salvar.',
        variant: 'destructive',
      })
      return
    }

    // T2b: parceiro(s) responsável(is)
    // Se nenhum parceiro foi explicitamente selecionado no dropdown multi-select mas há um responsável preenchido:
    let idsParceiros: string[] = Array.isArray(form.parceiro_ids) ? [...form.parceiro_ids] : []
    if (idsParceiros.length === 0 && form.responsavel) {
      const respTrim = String(form.responsavel).trim().toLowerCase()
      const match = parceiros.find(
        (p) =>
          String(p.nome || '')
            .trim()
            .toLowerCase() === respTrim ||
          respTrim.includes(
            String(p.nome || '')
              .trim()
              .toLowerCase(),
          ),
      )
      if (match) {
        idsParceiros = [match.id]
      }
    }

    // Se não for rascunho, exige parceiro responsável obrigatório
    if (!isRascunho && idsParceiros.length === 0) {
      const msgAviso =
        'Vincule pelo menos um parceiro/contato responsável no campo abaixo antes de salvar.'
      setDialogErro(msgAviso)
      toast({
        title: 'Parceiro/Contato obrigatório',
        description: msgAviso,
        variant: 'destructive',
      })
      return
    }

    setSalvando(true)
    try {
      const fd = new FormData()
      fd.append('titulo', form.titulo.trim())
      fd.append('responsavel', form.responsavel || '')
      // 18/11/2026 — DATA E HORA.
      // Antes era `form.prazo + ' 00:00:00.000Z'`: mesmo que a tela tivesse
      // hora, ela era zerada na gravação. Agora:
      //   · veio do datetime-local ("2026-11-19T14:30") → vira ISO local
      //   · veio só como data ("2026-11-19") → 00:00 do dia, como antes
      const prazoLimpo = String(form.prazo || '').trim()
      if (!prazoLimpo) {
        fd.append('prazo', '')
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(prazoLimpo)) {
        fd.append('prazo', prazoLimpo + ' 00:00:00.000Z')
      } else {
        // Valor de datetime-local: monta o ISO mantendo o horário do usuário.
        // (new Date("2026-11-19T14:30") já interpreta como hora local.)
        const d = new Date(prazoLimpo)
        fd.append('prazo', isNaN(d.getTime()) ? prazoLimpo : d.toISOString())
      }
      fd.append('recorrencia', form.recorrencia || 'Nenhuma')
      fd.append('prioridade_p', form.prioridade_p || 'P2')
      fd.append('status_kanban', form.status_kanban || 'triagem')
      fd.append('descricao', form.descricao || '')
      fd.append('vinculo_tipo', form.vinculo_tipo || '')
      fd.append('vinculo_id', form.vinculo_id || '')
      fd.append('empresa', form.empresa || '')
      fd.append('parceiros', JSON.stringify(idsParceiros))
      fd.append(
        'prioridade',
        form.prioridade_p === 'P1' ? 'alta' : form.prioridade_p === 'P2' ? 'media' : 'baixa',
      )
      fd.append(
        'status',
        form.status_kanban === 'concluido'
          ? 'concluida'
          : form.status_kanban === 'em_andamento'
            ? 'em_andamento'
            : 'pendente',
      )

      if (editando) {
        // Se editando, manter apenas os anexos já existentes que não foram removidos pelo usuário
        const originais: string[] = Array.isArray(editando.anexos)
          ? editando.anexos
          : editando.anexos
            ? [editando.anexos]
            : []
        const removidos = originais.filter((nome) => !anexosExistentes.includes(nome))
        for (const rem of removidos) {
          fd.append('anexos-', rem)
        }
      }

      // Adiciona novos arquivos selecionados
      for (const arq of arquivosNovos) {
        fd.append('anexos', arq)
      }

      let tarefaGravadaId = ''
      if (editando) {
        tarefaGravadaId = editando.id
        await pb.collection('tarefas').update(editando.id, fd)
        toast({
          title: isRascunho ? 'Rascunho salvo' : 'Tarefa atualizada',
          description: `A tarefa "${form.titulo.trim()}" foi salva com sucesso.`,
        })
      } else {
        fd.append('criado_por', user?.email || '')
        // 18/11/2026 — subtarefas criadas junto com a tarefa.
        // O campo é JSON: enviar ARRAY (não string), senão a subtarefa
        // "desaparece" na leitura seguinte.
        if (Array.isArray(form.subtarefas) && form.subtarefas.length > 0) {
          fd.append('subtarefas', JSON.stringify(form.subtarefas))
        }
        const novaTarefa = await pb.collection('tarefas').create(fd)
        tarefaGravadaId = novaTarefa.id
        toast({
          title: isRascunho ? 'Rascunho salvo' : 'Tarefa criada com sucesso',
          description: `A tarefa "${form.titulo.trim()}" foi ${isRascunho ? 'salva como rascunho' : 'adicionada'} com sucesso.`,
        })
      }

      // Se a tarefa foi montada com apoio da captura por IA, registrar no histórico da tarefa
      if (fraseCapturaIa && fraseCapturaIa.trim() && tarefaGravadaId) {
        try {
          const textoHistorico = `Tarefa criada via captura por IA: «${fraseCapturaIa.trim()}»`
          const chatFd = new FormData()
          chatFd.append('tarefa_id', tarefaGravadaId)
          chatFd.append('tarefa', tarefaGravadaId)
          chatFd.append('autor', user?.email || 'Assistente IA')
          // 20/11/2026 — BUG: 'ia' NÃO existe no select autor_tipo
          // (valores válidos: 'portal' | 'parceiro'). O PocketBase devolvia
          // 400 validation_invalid_value e a mensagem de histórico da
          // captura por IA NUNCA era gravada — falhava em silêncio porque
          // estava num catch que só fazia console.warn.
          chatFd.append('autor_tipo', 'portal')
          chatFd.append('texto', textoHistorico)
          await pb.collection('tarefas_chat').create(chatFd)
        } catch (chatErr) {
          console.warn('Não foi possível gravar no tarefas_chat (best-effort):', chatErr)
        }

        try {
          await pb.send('/backend/v1/auditoria', {
            method: 'POST',
            body: JSON.stringify({
              acao: 'ia_captura_tarefa',
              modulo: 'tarefas',
              detalhe: `Tarefa "${form.titulo.trim()}" montada via captura por IA: «${fraseCapturaIa.trim()}»`,
            }),
          })
        } catch (_) {
          /* best-effort */
        }
      }

      setDialog(false)
      setDialogErro('')
      setArquivosNovos([])
      setAnexosExistentes([])
      await carregar()
    } catch (e: any) {
      console.error('Erro ao salvar tarefa:', e)
      /**
       * MENSAGEM ÚTIL EM VEZ DE "Failed to create record." — 10/12/2026
       * =================================================================
       * O usuário Lucas viu só "Falha ao salvar tarefa: Failed to create
       * record." — a mensagem genérica do PocketBase, sem dizer QUAL campo
       * recusou. Ele não tinha como corrigir sozinho.
       *
       * O PocketBase devolve o detalhe em `data[campo].message`. Aqui ele é
       * extraído e vira a mensagem principal, com o campo no começo.
       */
      const dadosErro = e?.response?.data || e?.data || null
      let detalheCampo = ''
      if (dadosErro && typeof dadosErro === 'object') {
        for (const campo of Object.keys(dadosErro)) {
          const info = dadosErro[campo]
          if (info && typeof info === 'object' && info.message) {
            detalheCampo += (detalheCampo ? ' · ' : '') + campo + ': ' + info.message
          }
        }
      }
      const errDetalhe = detalheCampo || e?.response?.message || e?.message || String(e)
      const msgAmigavel = `Não foi possível salvar a tarefa. ${errDetalhe}`
      setDialogErro(msgAmigavel)
      setErro(msgAmigavel)
      toast({
        title: 'Erro ao salvar tarefa',
        description: msgAmigavel,
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  // T2: chat da tarefa — carrega histórico + envia mensagem c/ anexo opcional
  const carregarChat = async (tarefaId: string) => {
    setChatErro('')
    try {
      const r = await pb
        .collection('tarefas_chat')
        .getFullList({ filter: 'tarefa_id = "' + tarefaId + '"', sort: 'created' })
      setChatMsgs(r as any[])
    } catch (e) {
      setChatErro('Histórico indisponível: ' + String(e).slice(0, 60))
      setChatMsgs([])
    }
  }

  // ---------------------------------------------------------------------------
  // (3) MENÇÕES — estado e resolução
  // ---------------------------------------------------------------------------
  const [usuariosSistema, setUsuariosSistema] = useState<any[]>([])
  const [mencoesAbertas, setMencoesAbertas] = useState(false)
  const [mencoesTermo, setMencoesTermo] = useState('')
  const [mencoesIndice, setMencoesIndice] = useState(0)

  // lista de usuários do sistema, carregada uma vez ao abrir o módulo
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const us = await pb.collection('users').getFullList({ sort: 'name' })
        if (vivo) setUsuariosSistema(us as any[])
      } catch (err) {
        console.warn('Não foi possível carregar usuários para menções:', err)
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  const usuariosFiltrados = useMemo(() => {
    const q = mencoesTermo.trim().toLowerCase()
    const base = usuariosSistema.filter((u) => u?.email)
    if (!q) return base.slice(0, 8)
    return base
      .filter(
        (u) =>
          String(u.name || '')
            .toLowerCase()
            .includes(q) ||
          String(u.email || '')
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 8)
  }, [usuariosSistema, mencoesTermo])

  /**
   * Lê o texto e devolve os usuários citados com @.
   * Casa por NOME completo ou por E-MAIL digitado após o @.
   */
  const extrairMencoes = (texto: string): any[] => {
    const achados: any[] = []
    const vistos = new Set<string>()
    for (const u of usuariosSistema) {
      const nome = String(u.name || '').trim()
      const email = String(u.email || '').trim()
      if (!nome && !email) continue
      const alvos = [email, nome].filter(Boolean)
      for (const alvo of alvos) {
        const padrao = new RegExp('@' + alvo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
        if (padrao.test(texto) && !vistos.has(u.id)) {
          vistos.add(u.id)
          achados.push(u)
          break
        }
      }
    }
    return achados
  }

  /** Detecta o "@" em digitação e controla o autocomplete. */
  const aoDigitarChat = (valor: string) => {
    setNovoChat(valor)
    const m = /@([\p{L}\p{N}._-]*)$/u.exec(valor)
    if (m) {
      setMencoesTermo(m[1] || '')
      setMencoesAbertas(true)
      setMencoesIndice(0)
    } else {
      setMencoesAbertas(false)
      setMencoesTermo('')
    }
  }

  /** Insere o usuário escolhido no texto, substituindo o trecho "@termo". */
  const inserirMencao = (u: any) => {
    const alvo = String(u.email || u.name || '')
    setNovoChat((atual) => {
      const m = /@([\p{L}\p{N}._-]*)$/u.exec(atual)
      if (m) return atual.slice(0, m.index) + '@' + alvo + ' '
      return atual + '@' + alvo + ' '
    })
    setMencoesAbertas(false)
    setMencoesTermo('')
    setMencoesIndice(0)
  }

  const enviarChat = async () => {
    // TRAVA: se já há um envio em andamento, ignora o clique. É o que impede
    // a mensagem duplicada (duplo clique / Enter repetido / reenvio).
    if (enviandoChat) return
    if (!detalhe || (!novoChat.trim() && chatAnexos.length === 0)) return
    const textoEnviado = novoChat.trim()
    setEnviandoChat(true)
    setChatErro('')
    // limpa a caixa IMEDIATAMENTE: se o usuário clicar de novo, não há o que
    // reenviar — junto com a trava, fecha as duas portas da duplicação.
    setNovoChat('')
    const anexosEnviados = chatAnexos.slice()
    setChatAnexos([])
    try {
      const fd = new FormData()
      fd.append('tarefa_id', detalhe.id)
      // Regra de acesso do chat (migração 0070) exige a RELAÇÃO `tarefa`:
      // `tarefa_id` é texto e não serve para o filtro do PocketBase.
      fd.append('tarefa', detalhe.id)
      fd.append('autor', user?.email || '')
      fd.append('autor_tipo', 'portal')
      if (textoEnviado) fd.append('texto', textoEnviado)
      // vários anexos: o PocketBase aceita o mesmo nome de campo repetido
      for (const arq of anexosEnviados) fd.append('anexo', arq)
      const registroChat: any = await pb.collection('tarefas_chat').create(fd)

      // -------------------------------------------------------------------
      // (3) 17/11/2026 — MENÇÕES @ NOTIFICAM O USUÁRIO CITADO.
      //
      // DIRETIVA: "na aba chat/mensagens deve ser possível referenciar qualquer
      // usuário cadastrado, buscando ao digitar @, e ao enviar, mandar a
      // mensagem e o alerta/aviso ao usuário referenciado".
      //
      // Ao enviar, extraio os @menções do texto, resolvo para usuários de
      // verdade e crio uma notificação (sino) para cada um. O e-mail sai pelo
      // hook de chat, que já existe para tarefas_chat.
      // -------------------------------------------------------------------
      if (textoEnviado) {
        try {
          const citados = extrairMencoes(textoEnviado)
          for (const u of citados) {
            if (u.id && user?.id && u.id === user.id) continue
            if (
              u.email &&
              user?.email &&
              String(u.email).toLowerCase() === String(user.email).toLowerCase()
            ) {
              continue
            }
            await pb.collection('notificacoes').create({
              usuario_id: u.id || '',
              usuario_email: u.email || '',
              titulo: 'Você foi mencionado em "' + (detalhe.titulo || 'tarefa') + '"',
              mensagem:
                (user?.name || user?.email || 'Alguém') +
                ' mencionou você: ' +
                novoChat.trim().slice(0, 200),
              tipo: 'tarefa_mencao',
              tarefa_id: detalhe.id,
              rota: '/tarefas?tarefa=' + detalhe.id,
              autor_nome: user?.name || user?.email || '',
              autor_email: user?.email || '',
              lida: false,
            })
          }
        } catch (errMencao) {
          console.warn('Falha ao notificar menções:', errMencao)
        }
      }
      // auditoria (best-effort)
      try {
        await pb.send('/backend/v1/auditoria', {
          method: 'POST',
          body: JSON.stringify({
            acao: 'criar_registro',
            modulo: 'tarefas_chat',
            detalhe: 'Chat em "' + (detalhe.titulo || '') + '"',
          }),
        })
      } catch (_) {
        /* best-effort */
      }
      await carregarChat(detalhe.id)
    } catch (e) {
      setChatErro('Falha ao enviar: ' + String(e).slice(0, 80))
      // devolve o texto para o usuário não perder a mensagem
      setNovoChat(textoEnviado)
      setChatAnexos(anexosEnviados)
    } finally {
      setEnviandoChat(false)
    }
  }

  // 17/11/2026 — (2) campo `subtarefas` é do tipo JSON: gravar ARRAY.
  // `JSON.stringify` deixava uma STRING no banco e a subtarefa "desaparecia"
  // na leitura seguinte. Vale para os dois caminhos (aqui e no modal).
  const addSub = async () => {
    if (!detalhe || !novaSub.trim()) return
    const lista = Array.isArray(detalhe.subtarefas)
      ? [...detalhe.subtarefas]
      : (() => {
          try {
            const p = JSON.parse(detalhe.subtarefas || '[]')
            return Array.isArray(p) ? p : []
          } catch (_) {
            return []
          }
        })()
    lista.push({ t: novaSub.trim(), ok: false })
    try {
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: lista })
      setNovaSub('')
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      setDetalhe(upd)
    } catch (e: any) {
      setErro(String(e?.response?.data?.message || e?.message || e))
    }
  }

  const toggleSub = async (idx: number) => {
    if (!detalhe) return
    const lista = Array.isArray(detalhe.subtarefas)
      ? [...detalhe.subtarefas]
      : (() => {
          try {
            const p = JSON.parse(detalhe.subtarefas || '[]')
            return Array.isArray(p) ? p : []
          } catch (_) {
            return []
          }
        })()
    if (!lista[idx]) return
    lista[idx] = { ...lista[idx], ok: !lista[idx].ok }
    try {
      await pb.collection('tarefas').update(detalhe.id, { subtarefas: lista })
      const upd = await pb.collection('tarefas').getOne(detalhe.id)
      setDetalhe(upd)
    } catch (e: any) {
      setErro(String(e?.response?.data?.message || e?.message || e))
    }
  }

  // calendário do mês
  const diasMes = useMemo(() => {
    const [y, m] = mesRef.split('-').map(Number)
    const primeiro = new Date(y, m - 1, 1)
    const dias = new Date(y, m, 0).getDate()
    const offset = (primeiro.getDay() + 6) % 7 // semana começa segunda
    const cells: (string | null)[] = Array(offset).fill(null)
    for (let d = 1; d <= dias; d++) {
      cells.push(`${mesRef}-${String(d).padStart(2, '0')}`)
    }
    return cells
  }, [mesRef])

  const tarefasPorDia = (dia: string) =>
    itensFiltrados.filter((t) => String(t.prazo || '').slice(0, 10) === dia)

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[#1B5E20]" />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-8">
      {/* BARRA SUPERIOR: Título + Subtítulo */}
      {/* Item (b): a logo da empresa NÃO é exibida centralizada no topo do layout da
          tela. A logomarca permanece apenas no e-mail/PDF enviado (item do relatório),
          onde vem com o título dinâmico abaixo dela. */}
      <div className="pb-3 border-b border-gray-200/80">
        <h1 className="text-2xl lg:text-[26px] font-bold text-gray-900 tracking-tight flex items-center gap-2">
          <span className="text-[#1B5E20] text-xl font-bold tracking-tight select-none">|'|</span>{' '}
          Tarefas
        </h1>
        <p className="text-xs sm:text-[13px] text-gray-500 mt-0.5">
          Arraste os cartões para mudar a fase
        </p>
      </div>

      {erro && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700">
          {erro}
        </div>
      )}

      {/* FAIXA DE CONTADORES: Hoje, Atrasadas, Sem responsável, Em andamento */}
      <div className="flex items-center gap-3 text-xs text-gray-600 flex-wrap">
        <button
          type="button"
          onClick={() => setFiltroRapido((f) => (f === 'hoje' ? 'todos' : 'hoje'))}
          className={cn(
            'inline-flex items-center gap-1.5 hover:text-gray-900 transition-colors cursor-pointer py-0.5 px-1 rounded',
            filtroRapido === 'hoje' && 'font-bold text-[#1B5E20] bg-emerald-50',
          )}
        >
          <span>Hoje</span>
          <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
            {contadores.hoje}
          </span>
        </button>
        <span className="text-gray-300">·</span>
        <button
          type="button"
          onClick={() => setFiltroRapido((f) => (f === 'atrasadas' ? 'todos' : 'atrasadas'))}
          className={cn(
            'inline-flex items-center gap-1.5 hover:text-gray-900 transition-colors cursor-pointer py-0.5 px-1 rounded',
            filtroRapido === 'atrasadas' && 'font-bold text-red-700 bg-red-50',
          )}
        >
          <span>Atrasadas</span>
          <span
            className={cn(
              'px-1.5 py-0.2 rounded-full text-[11px] font-bold',
              contadores.atrasadas > 0
                ? 'bg-red-100 text-red-700 font-bold'
                : 'bg-gray-100 text-gray-700',
            )}
          >
            {contadores.atrasadas}
          </span>
        </button>
        <span className="text-gray-300">·</span>
        {/* 14/11/2026: "Semana" virou link aqui na faixa, ao lado de "Hoje".
            Antes era botão na barra de filtros — agora é link com contador,
            igual ao padrão de "Hoje". */}
        <button
          type="button"
          onClick={() => setFiltroRapido((f) => (f === 'semana' ? 'todos' : 'semana'))}
          className={cn(
            'inline-flex items-center gap-1.5 hover:text-gray-900 transition-colors cursor-pointer py-0.5 px-1 rounded',
            filtroRapido === 'semana' && 'font-bold text-[#1B5E20] bg-emerald-50',
          )}
        >
          <span>Semana</span>
          <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
            {contadores.semana}
          </span>
        </button>
        <span className="text-gray-300">·</span>
        <div className="inline-flex items-center gap-1.5 py-0.5 px-1 text-gray-500">
          <span>Sem responsável</span>
          <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
            {contadores.semResponsavel}
          </span>
        </div>
        <span className="text-gray-300">·</span>
        <div className="inline-flex items-center gap-1.5 py-0.5 px-1 text-gray-500">
          <span>Em andamento</span>
          <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
            {contadores.emAndamento}
          </span>
        </div>
      </div>

      {/* UMA ÚNICA LINHA DE FILTROS: Busca · Filtros rápidos (Todos, Hoje, Semana, Atrasadas, Minhas) · Botão agrupado de visão (Lista ▾ / Board ▾ / Calendário ▾) · Período ▾ · Empresa ▾ · Nova tarefa */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 flex-1 min-w-0">
          {/* Campo de busca */}
          <div className="relative w-full sm:w-56 lg:w-64">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value)}
              placeholder="Buscar tarefa..."
              className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-gray-200 rounded-full text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/20 focus:border-[#1B5E20]/40 transition-colors shadow-2xs"
            />
            {buscaTexto && (
              <button
                type="button"
                onClick={() => setBuscaTexto('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                title="Limpar busca"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Filtros rápidos: Todos, Hoje, Semana, Atrasadas, Minhas */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFiltroRapido('todos')}
              className={cn(
                'px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer',
                filtroRapido === 'todos'
                  ? 'bg-[#1B5E20] text-white shadow-xs'
                  : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:border-gray-300',
              )}
            >
              Todos
            </button>
            {/* 14/11/2026: "Hoje" REMOVIDO daqui — já existe como link com
                contador na faixa acima da busca. "Semana" também saiu daqui e
                virou link ao lado de "Hoje" na mesma faixa. */}
            {/* 14/11/2026: filtros "Atrasadas" e "Minhas" REMOVIDOS a pedido.
                O contador de atrasadas continua na faixa de KPIs acima. */}
          </div>

          {/* Botão agrupado de visão: posicionado À DIREITA de "Minhas", exibe o modo atual ("Lista ▾", "Board ▾" ou "Calendário ▾") */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-9 px-3 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-800 shadow-2xs inline-flex items-center gap-1.5 transition-colors focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/20 cursor-pointer"
                title="Alternar modo de visualização"
              >
                {vista === 'lista' && <List className="h-3.5 w-3.5 text-gray-600" />}
                {vista === 'kanban' && <Kanban className="h-3.5 w-3.5 text-[#1B5E20]" />}
                {vista === 'calendario' && <Calendar className="h-3.5 w-3.5 text-gray-600" />}
                <span>
                  {vista === 'lista' ? 'Lista' : vista === 'kanban' ? 'Board' : 'Calendário'}
                </span>
                <ChevronDown className="h-3 w-3 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40 bg-white">
              <DropdownMenuItem
                onClick={() => setVista('lista')}
                className={cn(
                  'text-xs font-medium cursor-pointer flex items-center justify-between',
                  vista === 'lista' && 'bg-emerald-50 text-[#1B5E20] font-bold',
                )}
              >
                <div className="flex items-center gap-2">
                  <List className="h-3.5 w-3.5" />
                  <span>Lista</span>
                </div>
                {vista === 'lista' && <Check className="h-3.5 w-3.5 text-[#1B5E20]" />}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setVista('kanban')}
                className={cn(
                  'text-xs font-medium cursor-pointer flex items-center justify-between',
                  vista === 'kanban' && 'bg-emerald-50 text-[#1B5E20] font-bold',
                )}
              >
                <div className="flex items-center gap-2">
                  <Kanban className="h-3.5 w-3.5" />
                  <span>Board</span>
                </div>
                {vista === 'kanban' && <Check className="h-3.5 w-3.5 text-[#1B5E20]" />}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setVista('calendario')}
                className={cn(
                  'text-xs font-medium cursor-pointer flex items-center justify-between',
                  vista === 'calendario' && 'bg-emerald-50 text-[#1B5E20] font-bold',
                )}
              >
                <div className="flex items-center gap-2">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Calendário</span>
                </div>
                {vista === 'calendario' && <Check className="h-3.5 w-3.5 text-[#1B5E20]" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Dropdown "Período ▾" */}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  'h-9 px-3 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 shadow-2xs inline-flex items-center gap-1.5 transition-colors focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/20 cursor-pointer',
                  (filtroPeriodo?.from || filtroPeriodo?.to) &&
                    'border-[#1B5E20] text-[#1B5E20] bg-emerald-50/50 font-semibold',
                )}
                title="Seletor de período"
              >
                <Calendar className="h-3.5 w-3.5 text-gray-500" />
                <span>
                  {filtroPeriodo?.from
                    ? filtroPeriodo.to
                      ? `${filtroPeriodo.from.toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                        })} — ${filtroPeriodo.to.toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                        })}`
                      : `A partir de ${filtroPeriodo.from.toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                        })}`
                    : 'Período'}
                </span>
                <ChevronDown className="h-3 w-3 text-gray-400" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-white" align="start">
              <div className="p-3 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-gray-900">Período</div>
                  <div className="text-[11px] text-gray-500">Selecione início e fim</div>
                </div>
                {filtroPeriodo?.from && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setFiltroPeriodo(undefined)}
                    className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                  >
                    Limpar
                  </Button>
                )}
              </div>
              <CalendarPicker
                mode="range"
                selected={filtroPeriodo as any}
                onSelect={(range: any) => setFiltroPeriodo(range)}
                numberOfMonths={1}
                className="rounded-md"
              />
            </PopoverContent>
          </Popover>

          {/* Dropdown "Empresa ▾" */}
          <Select value={empresaFiltroAtiva} onValueChange={(v) => setFiltroEmpresa(v)}>
            <SelectTrigger
              className="h-9 min-w-[150px] max-w-[200px] bg-white border-gray-200 text-xs font-medium text-gray-800 shadow-2xs focus:ring-[#1B5E20] rounded-lg"
              aria-label="Filtro de empresa"
            >
              <div className="flex items-center gap-1.5 truncate">
                {empresaFiltroAtiva !== 'todas' ? (
                  <EmpresaIcon nome={empresaFiltroAtiva} className="h-3.5 w-3.5" />
                ) : (
                  <UsersIcon className="h-3.5 w-3.5 text-gray-500 shrink-0" />
                )}
                <span className="truncate">
                  {empresaFiltroAtiva === 'todas' ? 'Todas empresas' : empresaFiltroAtiva}
                </span>
              </div>
            </SelectTrigger>
            <SelectContent align="start" className="w-[200px] bg-white">
              <SelectItem value="todas">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-gray-400" />
                  <span>Todas empresas</span>
                </div>
              </SelectItem>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.nome}>
                  <div className="flex items-center gap-2">
                    <EmpresaIcon nome={e.nome} className="h-4 w-4" />
                    <span>{e.nome}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* 14/11/2026: dropdown "Origem" REMOVIDO a pedido do dono.
              O filtro continua existindo no estado (filtroOrigem) e no
              processamento — só não há mais controle na tela, então o valor
              fica sempre "todos". */}

          {/* Botão Enviar (para ciência e acompanhamento) */}
          <TarefasEnviarPopover
            tarefasVisiveis={itensLista}
            parceirosTodos={parceiros}
            disabled={loading || itensLista.length === 0}
          />

          {/* Botão Nova tarefa — só com permissão de criar do grupo */}
          {podeNovo && (
            <Button
              onClick={() => abrirNova('triagem')}
              className="h-9 px-3.5 text-xs font-semibold bg-[#1B5E20] hover:bg-[#0F3D13] text-white shadow-xs rounded-lg flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" /> Nova tarefa
            </Button>
          )}
        </div>

        {/* Limpar filtros ativos se houver */}
        {(buscaTexto ||
          filtroRapido !== 'todos' ||
          filtroPeriodo?.from ||
          filtroOrigem !== 'todos' ||
          empresaFiltroAtiva !== 'todas') && (
          <button
            type="button"
            onClick={() => {
              setBuscaTexto('')
              setFiltroRapido('todos')
              setFiltroPeriodo(undefined)
              setFiltroOrigem('todos')
              setFiltroEmpresa('todas')
            }}
            className="text-xs text-gray-500 hover:text-red-600 font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <X className="h-3 w-3" /> Limpar filtros
          </button>
        )}
      </div>

      {/* Vista: Lista (Tabela com colunas ordenáveis ao clique, reorganizáveis e redimensionáveis por arrasto) */}
      {vista === 'lista' && (
        <TarefasListaView
          itens={itensLista}
          onAbrirDetalhe={abrirDetalhe}
          onAbrirEditar={(t) => {
            if (!podeEditarTarefa(t)) return
            abrirEditar(t)
          }}
          onExcluir={(t) => {
            if (!podeExcluirTarefa(t)) return
            setExcluindoTarefa(t)
          }}
          onMoverStatus={(t, s) => {
            // mover de coluna é edição: só nas próprias (ou Admin)
            if (!podeEditarTarefa(t)) return
            mover(t, s)
          }}
          onAlterarPrioridade={(t, p) => {
            if (!podeEditarTarefa(t)) return
            alterarPrioridade(t, p)
          }}
          onAlterarRecorrencia={(t, r) => {
            if (!podeEditarTarefa(t)) return
            alterarRecorrencia(t, r)
          }}
          onAbrirNova={podeNovo ? abrirNova : undefined}
          obterIconeEmpresa={obterIconeEmpresa}
          onVincularProjeto={abrirVincularProjeto}
          onDesvincularProjeto={abrirDesvincularProjeto}
          onDuplicar={abrirDuplicar}
          usuarioKey={String((user as any)?.id || (user as any)?.email || '')}
          podeEditarTarefa={podeEditarTarefa}
          podeExcluirTarefa={podeExcluirTarefa}
        />
      )}

      {/* Vista: Kanban — 5 colunas (Triagem âmbar, A Fazer com limite 5, Em Andamento, Bloqueado vermelho, Concluído verde) */}
      {vista === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 items-start">
          {COLUNAS.map((col) => {
            const isTriagem = col.key === 'triagem'
            const isAFazer = col.key === 'a_fazer'
            const isBloqueado = col.key === 'bloqueado'
            const isConcluido = col.key === 'concluido'
            const isEmAndamento = col.key === 'em_andamento'
            const isOver = colunaHover === col.key && arrastandoTarefa?.status_kanban !== col.key

            // 17/11/2026 — (c) CARDS EM ORDEM CRESCENTE DE DATA.
            // O filtro não ordenava nada: os cards saíam na ordem do array
            // carregado (mais recente primeiro). Agora cada coluna é ordenada
            // pelo prazo, do mais antigo para o mais novo; tarefa sem prazo
            // vai para o fim da coluna.
            const cards = itensLista
              .filter((t) => (t.status_kanban || 'triagem') === col.key)
              .slice()
              .sort((a: any, b: any) => {
                const pa = a.prazo ? String(a.prazo).slice(0, 10) : ''
                const pb = b.prazo ? String(b.prazo).slice(0, 10) : ''
                if (!pa && !pb) return 0
                if (!pa) return 1
                if (!pb) return -1
                return pa.localeCompare(pb)
              })

            return (
              <div
                key={col.key}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (colunaHover !== col.key) setColunaHover(col.key)
                }}
                onDragLeave={(e) => {
                  // Só limpa se estiver saindo da coluna de fato
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    if (colunaHover === col.key) setColunaHover(null)
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  setColunaHover(null)
                  const id = e.dataTransfer.getData('text/plain')
                  const tarefaArrastada = itens.find((t) => t.id === id) || arrastandoTarefa
                  // 18/11/2026 — arrastar também é edição: só nas próprias.
                  if (
                    tarefaArrastada &&
                    tarefaArrastada.status_kanban !== col.key &&
                    podeEditarTarefa(tarefaArrastada)
                  ) {
                    mover(tarefaArrastada, col.key)
                  }
                  setArrastandoTarefa(null)
                }}
                className={cn(
                  'rounded-2xl transition-all flex flex-col',
                  isTriagem
                    ? 'bg-[#FFF9EC] border-2 border-amber-300 shadow-xs'
                    : 'bg-gray-50/70 border border-gray-200/80',
                  isOver && 'ring-2 ring-[#1B5E20] border-[#1B5E20] bg-emerald-50/30 shadow-md',
                )}
              >
                {/* Cabeçalho da coluna */}
                <div
                  className={cn(
                    'p-3.5 border-b',
                    isTriagem ? 'border-amber-200/70' : 'border-gray-200/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {isTriagem && (
                        <div className="w-5 h-5 rounded-md bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
                          <Inbox className="h-3.5 w-3.5" />
                        </div>
                      )}
                      {isAFazer && (
                        <div className="w-5 h-5 rounded-md bg-gray-200/60 text-gray-600 flex items-center justify-center shrink-0">
                          <FileText className="h-3.5 w-3.5" />
                        </div>
                      )}
                      {isEmAndamento && (
                        <div className="w-5 h-5 rounded-md bg-blue-100/60 text-blue-600 flex items-center justify-center shrink-0">
                          <Play className="h-3.5 w-3.5" />
                        </div>
                      )}
                      {isBloqueado && (
                        <div className="w-5 h-5 rounded-md bg-red-100/60 text-red-600 flex items-center justify-center shrink-0">
                          <Lock className="h-3.5 w-3.5" />
                        </div>
                      )}
                      {isConcluido && (
                        <div className="w-5 h-5 rounded-md bg-emerald-100/60 text-emerald-600 flex items-center justify-center shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </div>
                      )}

                      <span
                        className={cn(
                          'text-xs font-bold tracking-tight truncate',
                          isTriagem && 'text-amber-900',
                          isAFazer && 'text-gray-800',
                          isEmAndamento && 'text-blue-700',
                          isBloqueado && 'text-red-700',
                          isConcluido && 'text-emerald-700',
                        )}
                      >
                        {col.label}
                      </span>

                      {/* Chip visual "Limite 5" na coluna A Fazer */}
                      {isAFazer && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-gray-200/80 text-gray-600">
                          limite 5
                        </span>
                      )}

                      {/* Contador âmbar destacado em Triagem */}
                      {isTriagem && (
                        <span className="text-[11px] font-bold px-2 py-0.2 rounded-full bg-amber-500 text-white shadow-2xs">
                          {cards.length}
                        </span>
                      )}
                    </div>

                    {/* Contador discreto nas outras colunas e menu opcional */}
                    {!isTriagem && (
                      <span className="text-xs font-bold text-gray-400 tabular-nums">
                        {cards.length}
                      </span>
                    )}

                    {isTriagem && podeNovo && (
                      <button
                        type="button"
                        onClick={() => abrirNova('triagem')}
                        className="text-amber-700/60 hover:text-amber-900 p-0.5 rounded transition-colors"
                        title="Nova tarefa na Triagem"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Linha de apoio exclusiva da Triagem */}
                  {isTriagem && (
                    <p className="text-[11px] text-amber-800/80 mt-1.5 leading-tight font-medium">
                      Tarefas novas — defina responsável e prazo
                    </p>
                  )}
                </div>

                {/* Lista de cartões */}
                <div className="p-2.5 space-y-2.5 flex-1 min-h-[360px] flex flex-col justify-between">
                  <div className="space-y-2.5">
                    {/* Indicador visual de destino do drop no topo quando arrastando */}
                    {isOver && (
                      <div className="h-14 rounded-xl border-2 border-dashed border-[#1B5E20] bg-emerald-50/60 flex items-center justify-center text-xs font-semibold text-[#1B5E20] animate-pulse">
                        Solte para mover para {col.label}
                      </div>
                    )}

                    {cards.map((t) => {
                      const anexosCount = Array.isArray(t.anexos)
                        ? t.anexos.length
                        : t.anexos
                          ? 1
                          : 0
                      const responsavelLimpo = limparTextoResponsavel(t.responsavel)
                      const semResponsavel = !responsavelLimpo
                      const semPrazo = !t.prazo || !t.prazo.trim()
                      const temRecorrencia = t.recorrencia && t.recorrencia !== 'Nenhuma'

                      const iniciaisResponsavel = obterIniciaisResponsavel(responsavelLimpo)

                      return (
                        <div
                          key={t.id}
                          draggable={podeEditarTarefa(t)}
                          onDragStart={(e) => {
                            // cartão de outra pessoa não sai do lugar
                            if (!podeEditarTarefa(t)) {
                              e.preventDefault()
                              return
                            }
                            e.dataTransfer.setData('text/plain', t.id)
                            e.dataTransfer.effectAllowed = 'move'
                            setArrastandoTarefa(t)
                          }}
                          onDragEnd={() => {
                            setArrastandoTarefa(null)
                            setColunaHover(null)
                          }}
                          onClick={() => abrirDetalhe(t)}
                          className={cn(
                            'group bg-white rounded-xl border border-gray-200/90 p-3 shadow-xs hover:shadow-md transition-all cursor-grab active:cursor-grabbing select-none',
                            arrastandoTarefa?.id === t.id && 'opacity-40 scale-95 border-dashed',
                          )}
                        >
                          {/* 1ª Linha: Prioridade (P1/P2/P3), Empresa (com ícone EmpresaIcon) e Menu de 3 pontos */}
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={cn(
                                  'text-[10px] font-bold px-1.5 py-0.5 rounded',
                                  PRIO_COR[t.prioridade_p || 'P3'],
                                )}
                              >
                                {t.prioridade_p || 'P3'}
                              </span>

                              {t.empresa ? (
                                <div className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 truncate">
                                  <EmpresaIcon nome={t.empresa} className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{t.empresa}</span>
                                </div>
                              ) : null}
                            </div>

                            {/* Menu de três pontos: Mudar Status, Editar, Excluir (sem lixeira direta no cartão) */}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  onClick={(e) => e.stopPropagation()}
                                  className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors opacity-70 group-hover:opacity-100 focus:opacity-100"
                                  title="Opções do cartão"
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="end"
                                className="w-48 bg-white"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                                  Mudar status
                                </div>
                                {/* 18/11/2026 — PERMISSÃO POR TAREFA NO KANBAN.
                                    Antes o menu usava `podeEditar`/`podeExcluir`
                                    GLOBAIS: qualquer usuário via "Editar" e
                                    "Excluir" em todo cartão. A regra do dono é
                                    por tarefa — editar só as próprias, excluir
                                    só o Admin. A lista já tinha; o board não. */}
                                {COLUNAS.map((destino) => (
                                  <DropdownMenuItem
                                    key={destino.key}
                                    disabled={!podeEditarTarefa(t)}
                                    onClick={() => podeEditarTarefa(t) && mover(t, destino.key)}
                                    className={cn(
                                      'text-xs font-medium cursor-pointer flex items-center justify-between disabled:opacity-40 disabled:cursor-not-allowed',
                                      (t.status_kanban || 'triagem') === destino.key &&
                                        'bg-emerald-50 text-[#1B5E20] font-bold',
                                    )}
                                  >
                                    <span>{destino.label}</span>
                                    {(t.status_kanban || 'triagem') === destino.key && (
                                      <Check className="h-3 w-3 text-[#1B5E20]" />
                                    )}
                                  </DropdownMenuItem>
                                ))}

                                <div className="my-1 border-t border-gray-100" />

                                {podeEditarTarefa(t) && (
                                  <DropdownMenuItem
                                    onClick={() => abrirEditar(t)}
                                    className="text-xs font-medium cursor-pointer flex items-center gap-2 text-gray-700"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-gray-500" />
                                    <span>Editar tarefa</span>
                                  </DropdownMenuItem>
                                )}

                                {/**
                                 * DUPLICAR NO CARD DO KANBAN — item b (08/12/2026)
                                 * ================================================
                                 * O DONO: "duplicar não aparece em '...'".
                                 *
                                 * CAUSA: eu havia colocado a ação apenas no menu da
                                 * vista LISTA (`TarefasListaView`). Este é o menu do
                                 * CARD do Board, que tem o seu próprio
                                 * `DropdownMenuItem` — e é este que o dono abre ao
                                 * clicar no "…" da tarefa.
                                 *
                                 * Agora existe nos dois lugares.
                                 */}
                                {podeEditarTarefa(t) && (
                                  <DropdownMenuItem
                                    onClick={() => abrirDuplicar(t)}
                                    className="text-xs font-medium cursor-pointer flex items-center gap-2 text-gray-700"
                                  >
                                    <Copy className="h-3.5 w-3.5 text-gray-500" />
                                    <span>Duplicar tarefa</span>
                                  </DropdownMenuItem>
                                )}

                                {/* excluir é EXCLUSIVO do Admin (regra do dono) */}
                                {podeExcluirTarefa(t) && (
                                  <DropdownMenuItem
                                    onClick={() => setExcluindoTarefa(t)}
                                    className="text-xs font-medium cursor-pointer flex items-center gap-2 text-red-600 focus:text-red-700 focus:bg-red-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                                    <span>Excluir tarefa</span>
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>

                          {/* Título: em até 2 linhas */}
                          <h4 className="text-[13px] font-semibold text-gray-900 leading-snug line-clamp-2 mb-1">
                            {t.titulo}
                          </h4>

                          {/* (e) 16/11/2026 — INSTITUIÇÃO ABAIXO DO TÍTULO.
                              Tarefas criadas pela aba Tratamentos gravam o
                              instituto na 1ª linha da descrição. O card não
                              renderizava `descricao`, então o dado existia no
                              banco e ficava invisível (relato do dono). */}
                          {t.vinculo_tipo === 'tratamento' && t.descricao ? (
                            <p className="text-[11px] text-gray-500 leading-snug line-clamp-1 mb-2">
                              {String(t.descricao).split('\n')[0]}
                            </p>
                          ) : (
                            <div className="mb-1.5" />
                          )}

                          {/* Base do cartão: Responsável com avatar + Prazo com ícone de calendário */}
                          <div className="flex items-center justify-between gap-2 text-[11px] text-gray-600 mb-1.5 flex-wrap">
                            {/* Responsável com avatar ou aviso destacado em âmbar */}
                            {semResponsavel ? (
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 font-medium text-[11px]">
                                <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                <span>Sem responsável</span>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 min-w-0">
                                <div className="w-5 h-5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[9px] flex items-center justify-center shrink-0">
                                  {iniciaisResponsavel || '—'}
                                </div>
                                <span
                                  className="text-gray-700 font-medium truncate max-w-[120px]"
                                  title={responsavelLimpo}
                                >
                                  {responsavelLimpo}
                                </span>
                              </div>
                            )}

                            {/* Prazo com ícone de calendário ou aviso destacado em âmbar */}
                            {semPrazo ? (
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 font-medium text-[11px]">
                                <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                <span>Sem prazo</span>
                              </div>
                            ) : (
                              <div
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] tabular-nums shrink-0',
                                  String(t.prazo).slice(0, 10) < hoje &&
                                    t.status_kanban !== 'concluido'
                                    ? 'text-red-600 font-bold'
                                    : 'text-gray-500 font-medium',
                                )}
                              >
                                <Calendar className="h-3 w-3 text-gray-400 shrink-0" />
                                <span>{fmtData(t.prazo)}</span>
                              </div>
                            )}
                          </div>

                          {/* Linha complementar de tags: Recorrência e Anexos */}
                          {(temRecorrencia || anexosCount > 0) && (
                            <div className="flex items-center gap-2 mt-2 pt-2 border-t border-gray-100/80 flex-wrap">
                              {temRecorrencia && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <Repeat className="h-2.5 w-2.5" />
                                  <span>{t.recorrencia}</span>
                                </span>
                              )}

                              {anexosCount > 0 && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] text-gray-500 font-medium ml-auto"
                                  title={`${anexosCount} anexo(s)`}
                                >
                                  <Paperclip className="h-3 w-3 text-gray-400" />
                                  <span>{anexosCount}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}

                    {/* Estado vazio discreto */}
                    {cards.length === 0 && (
                      <div className="rounded-xl border border-dashed border-gray-200 bg-white/60 p-6 text-center my-auto flex flex-col items-center justify-center">
                        <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 mb-2">
                          {isAFazer ? (
                            <FileText className="h-4 w-4" />
                          ) : isEmAndamento ? (
                            <Play className="h-4 w-4" />
                          ) : isBloqueado ? (
                            <Lock className="h-4 w-4" />
                          ) : isConcluido ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            <Inbox className="h-4 w-4" />
                          )}
                        </div>
                        <p className="text-xs font-semibold text-gray-600">Nenhuma tarefa aqui</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">Mova cartões da triagem</p>
                      </div>
                    )}
                  </div>

                  {/* Linha "+ Adicionar tarefa" ao final de cada coluna */}
                  <button
                    type="button"
                    onClick={() => abrirNova(col.key)}
                    className={cn(
                      'w-full py-2 px-3 rounded-xl border border-dashed text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer mt-2',
                      isTriagem
                        ? 'border-amber-300 text-amber-800 hover:bg-amber-100/50 hover:border-amber-400'
                        : 'border-gray-200 text-gray-500 hover:bg-white hover:text-gray-900 hover:border-gray-300',
                    )}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Adicionar tarefa</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Calendário: Reestruturado com visão padrão Semanal (7 colunas), cartões compactos, atrasadas destacadas, navegador com extenso e painel lateral com totais da semana e carga por pessoa */}
      {vista === 'calendario' && (
        <TarefasCalendarioView
          itens={itensLista}
          hoje={hoje}
          onAbrirDetalhe={abrirDetalhe}
          onAbrirNova={abrirNova}
          mesRef={mesRef}
          setMesRef={setMesRef}
          diasMes={diasMes}
        />
      )}

      {/* Diálogo unificado Nova/Editar Tarefa — Modelo "IA primeiro" fiel ao mockup visual */}
      <TarefaFormDialog
        open={dialog}
        onOpenChange={(aberto) => {
          if (!aberto && ouvindo) {
            pararOuvir()
          }
          setDialog(aberto)
        }}
        editando={editando}
        form={form}
        setForm={setForm}
        empresas={empresas}
        parceiros={parceiros}
        obterIconeEmpresa={obterIconeEmpresa}
        onAbrirNovoParceiro={() => setNovoParceiroModalAberto(true)}
        arquivosNovos={arquivosNovos}
        setArquivosNovos={setArquivosNovos}
        anexosExistentes={anexosExistentes}
        setAnexosExistentes={setAnexosExistentes}
        dialogErro={dialogErro}
        setDialogErro={setDialogErro}
        salvando={salvando}
        onSalvar={salvar}
      />

      {/* Detalhe da tarefa — Versão A: Layout 3 Zonas fiel ao mockup */}
      <TarefaDetalheModal
        detalhe={detalhe}
        aoDigitarChat={aoDigitarChat}
        mencoesAbertas={mencoesAbertas}
        usuariosFiltrados={usuariosFiltrados}
        mencoesIndice={mencoesIndice}
        setMencoesIndice={setMencoesIndice}
        inserirMencao={inserirMencao}
        setMencoesAbertas={setMencoesAbertas}
        onClose={() => setDetalhe(null)}
        onEditar={(t) => abrirEditar(t)}
        onCompartilhar={(t) => abrirCompartilhar(t)}
        onExcluir={(t) => setExcluindoTarefa(t)}
        onMover={async (t, novo) => {
          await mover(t, novo)
          // Atualiza o estado em memória do detalhe
          setDetalhe((prev: any) =>
            prev && prev.id === t.id
              ? {
                  ...prev,
                  status_kanban: novo,
                  status:
                    novo === 'concluido'
                      ? 'concluida'
                      : novo === 'em_andamento'
                        ? 'em_andamento'
                        : 'pendente',
                }
              : prev,
          )
        }}
        onSubtarefasAtualizadas={(upd) => {
          // 18/11/2026 — DEFEITO (f): "ao inserir uma subtarefa a tela pisca e
          // dá uma travada como se abrisse nova tela".
          //
          // CAUSA: este callback chamava `carregar()`, que é a RECARGA DA
          // PÁGINA INTEIRA (setCarregando(true) → busca todas as tarefas →
          // re-render completo). Inserir uma subtarefa disparava um ciclo de
          // rede e um remount de toda a lista, com o modal aberto por cima.
          //
          // CORREÇÃO: atualiza SÓ o item alterado no estado. A subtarefa é um
          // campo da própria tarefa; o resto da lista não mudou. Sem rede, sem
          // pisca, sem travada.
          setDetalhe(upd)
          setItens((prev) => prev.map((it) => (it.id === upd.id ? { ...it, ...upd } : it)))
        }}
        // item 4: recarrega o chat depois de editar/apagar mensagem (admin)
        aoAtualizarChat={() => {
          const idAtual = detalhe?.id
          if (idAtual) carregarChat(idAtual)
        }}
        onVincularProjeto={(t) => abrirVincularProjeto(t)}
        onDesvincularProjeto={(t) => abrirDesvincularProjeto(t)}
        chatMsgs={chatMsgs}
        novoChat={novoChat}
        setNovoChat={setNovoChat}
        chatAnexos={chatAnexos}
        setChatAnexos={setChatAnexos}
        enviarChat={enviarChat}
        chatErro={chatErro}
      />

      {/* Diálogo de ação rápida: Vincular tarefa a projeto (exige projeto + marco na mesma tela) */}
      <Dialog open={!!vincularModalTarefa} onOpenChange={(o) => !o && setVincularModalTarefa(null)}>
        <DialogContent className="bg-white max-w-md p-6 rounded-xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-gray-900">
              Vincular tarefa a projeto
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <p className="text-gray-600">
              Ao vincular a tarefa{' '}
              <strong className="text-gray-900">"{vincularModalTarefa?.titulo}"</strong> a um
              projeto, ela passa a contar no progresso do projeto e precisa obrigatoriamente estar
              associada a um marco.
            </p>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-700">
                Projeto <span className="text-red-500">*</span>
              </Label>
              <Select value={projetoVincularId} onValueChange={handleSelecionarProjetoParaVincular}>
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue placeholder="Selecione o projeto" />
                </SelectTrigger>
                <SelectContent className="bg-white max-h-56">
                  {projetosParaVincular.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {projetoVincularId && (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-gray-700">
                  Marco <span className="text-red-500">*</span>
                </Label>
                {carregandoMarcosVincular ? (
                  <div className="flex items-center gap-2 text-gray-500 text-xs py-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B5E20]" />
                    <span>Carregando marcos do projeto...</span>
                  </div>
                ) : marcosParaVincular.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs">
                    Este projeto ainda não possui marcos cadastrados. Crie um marco no projeto antes
                    de vincular esta tarefa.
                  </div>
                ) : (
                  <Select
                    value={marcoVincularId}
                    onValueChange={(v) => {
                      setMarcoVincularId(v)
                      setErroVinculoModal('')
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue placeholder="Selecione o marco" />
                    </SelectTrigger>
                    <SelectContent className="bg-white max-h-56">
                      {marcosParaVincular.map((m) => (
                        <SelectItem key={m.id} value={m.id} className="text-xs">
                          {m.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}

            {erroVinculoModal && (
              <p role="alert" className="text-xs text-red-600 font-medium">
                {erroVinculoModal}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-gray-100">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setVincularModalTarefa(null)}
              disabled={salvandoVinculo}
              className="h-9 text-xs"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={confirmarVinculoProjeto}
              disabled={salvandoVinculo || !projetoVincularId || !marcoVincularId}
              className="h-9 bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-xs font-semibold"
            >
              {salvandoVinculo ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Confirmar vínculo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de ação rápida: Desvincular do projeto */}
      <Dialog
        open={!!desvincularModalTarefa}
        onOpenChange={(o) => !o && setDesvincularModalTarefa(null)}
      >
        <DialogContent className="bg-white max-w-sm p-6 rounded-xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-amber-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" /> Desvincular do projeto
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 text-[13px] text-gray-700 leading-relaxed">
            Esta tarefa deixará de contar no progresso do projeto{' '}
            <strong className="text-gray-900 font-semibold">
              {desvincularModalTarefa?.expand?.projeto_id?.nome ||
                desvincularModalTarefa?.projeto_nome ||
                'vinculado'}
            </strong>
            . Confirmar?
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-gray-100">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDesvincularModalTarefa(null)}
              disabled={salvandoDesvinculo}
              className="h-9 text-xs"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={confirmarDesvinculoProjeto}
              disabled={salvandoDesvinculo}
              className="h-9 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              {salvandoDesvinculo ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Confirmar desvinculação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmação de exclusão da tarefa */}
      <Dialog open={!!excluindoTarefa} onOpenChange={(o) => !o && setExcluindoTarefa(null)}>
        <DialogContent className="bg-white max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <Trash2 className="h-4 w-4" /> Excluir Tarefa
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 text-[13px] text-gray-700 leading-relaxed">
            Tem certeza que deseja excluir a tarefa{' '}
            <strong className="text-gray-900 font-semibold">"{excluindoTarefa?.titulo}"</strong>?
            Esta ação é irreversível e removerá todos os dados do kanban e histórico de chat.
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setExcluindoTarefa(null)}
              className="h-9"
              disabled={excluindoEmAndamento}
            >
              Cancelar
            </Button>
            <Button
              onClick={confirmarExclusao}
              disabled={excluindoEmAndamento}
              className="h-9 bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              {excluindoEmAndamento ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 mr-1.5" />
              )}
              Confirmar Exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo unificado de Cadastro de Novo Parceiro (mesmo de Parceiros & Contatos) */}
      <ParceiroCadastroDialog
        open={novoParceiroModalAberto}
        onOpenChange={setNovoParceiroModalAberto}
        empresaPadrao={form.empresa || empresaFiltroAtiva}
        onSalvo={async (novoParceiro) => {
          // Atualiza lista de parceiros em memória
          await carregarParceiros()
          if (novoParceiro && novoParceiro.id) {
            // Seleciona automaticamente o novo parceiro criado
            setForm((f: any) => {
              const curIds = f.parceiro_ids || []
              const novosIds = curIds.includes(novoParceiro.id)
                ? curIds
                : [...curIds, novoParceiro.id]
              return {
                ...f,
                parceiro_ids: novosIds,
                responsavel: f.responsavel ? f.responsavel : novoParceiro.nome,
              }
            })
            toast({
              title: 'Parceiro cadastrado e selecionado',
              description: `"${novoParceiro.nome}" foi vinculado automaticamente à tarefa.`,
            })
          }
        }}
      />

      {/* T2c: Compartilhar tarefa com parceiro (WhatsApp / e-mail) */}
      <Dialog open={!!compartilhar} onOpenChange={(o) => !o && setCompartilhar(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#1B5E20]" /> Compartilhar tarefa
              </span>
              <button
                onClick={() => setCompartilhar(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            </DialogTitle>
          </DialogHeader>
          {compartilhar && (
            <div className="space-y-3">
              <div className="grid gap-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Parceiro/contato vinculado
                </Label>
                <Select
                  value={compartilhar.parceiroId}
                  onValueChange={(v) => setCompartilhar({ ...compartilhar, parceiroId: v })}
                >
                  <SelectTrigger className="h-10 bg-gray-50">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {compartilhar.parceiros.map((p: any) => {
                      const nomeLimpo = limparTextoResponsavel(p.nome) || p.nome
                      return (
                        <SelectItem key={p.id} value={p.id}>
                          {nomeLimpo} {p.whatsapp ? '(WA)' : ''} {p.email ? '(e-mail)' : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => compartilharTarefa(compartilhar.tarefa, 'whatsapp')}
                  disabled={!compartilhar.parceiroId}
                >
                  <MessageSquare className="h-4 w-4 mr-1.5" /> WhatsApp
                </Button>
                <Button
                  className="h-11 bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
                  onClick={() => compartilharTarefa(compartilhar.tarefa, 'email')}
                  disabled={!compartilhar.parceiroId}
                >
                  <Mail className="h-4 w-4 mr-1.5" /> E-mail
                </Button>
              </div>
              <p className="text-[11px] text-gray-400">
                WhatsApp abre o app com a tarefa preenchida; e-mail envia direto pelo relay do
                portal.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/**
       * DIÁLOGO DE DUPLICAR — item b (08/12/2026)
       * =========================================
       * Pede os três dados do pedido do dono: recorrência, data de início e
       * data de término. A duplicata nasce na MESMA etapa da original.
       */}
      <Dialog open={!!duplicando} onOpenChange={(o) => !o && setDuplicando(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Duplicar tarefa</DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              A cópia entra na etapa{' '}
              <strong className="text-gray-800">
                {duplicando?.status_kanban === 'concluido'
                  ? 'Concluído'
                  : duplicando?.status_kanban === 'em_andamento'
                    ? 'Em Andamento'
                    : duplicando?.status_kanban === 'bloqueado'
                      ? 'Bloqueado'
                      : duplicando?.status_kanban === 'triagem'
                        ? 'Triagem'
                        : 'A Fazer'}
              </strong>{' '}
              com o mesmo título e responsável. Anexos e histórico não vão junto.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div>
              <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                Recorrência
              </label>
              <select
                value={dupRec}
                onChange={(e) => setDupRec(e.target.value)}
                className="h-9 w-full rounded-md border border-gray-200 bg-gray-50 px-2 text-xs"
              >
                {['Nenhuma', 'Diária', 'Semanal', 'Mensal', 'Anual'].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                  Data de início
                </label>
                <input
                  type="date"
                  value={dupIni}
                  onChange={(e) => setDupIni(e.target.value)}
                  className="h-9 w-full rounded-md border border-gray-200 bg-gray-50 px-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                  Data de término
                </label>
                <input
                  type="date"
                  value={dupFim}
                  onChange={(e) => setDupFim(e.target.value)}
                  className="h-9 w-full rounded-md border border-gray-200 bg-gray-50 px-2 text-xs"
                />
              </div>
            </div>
            {dupRec !== 'Nenhuma' && dupFim && (
              <p className="text-[10.5px] text-emerald-700">
                Serão criadas {ocorrenciasDuplicar().length} tarefa(s), uma por período, entre as
                duas datas.
              </p>
            )}
            {dupErro && <p className="text-[11px] text-red-600">{dupErro}</p>}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDuplicando(null)}
              disabled={dupSalvando}
              className="h-9 text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void confirmarDuplicar()}
              disabled={dupSalvando}
              className="h-9 text-xs bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
            >
              {dupSalvando ? 'Duplicando…' : 'Duplicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
