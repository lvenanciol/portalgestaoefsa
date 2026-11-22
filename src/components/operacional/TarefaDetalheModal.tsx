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
import { EmpresaIcon } from '@/components/operacional/EmpresaIcon'
import { limparTextoResponsavel, obterIniciaisResponsavel } from '@/lib/responsavel-utils'

interface Props {
  detalhe: any
  onClose: () => void
  onEditar: (tarefa: any) => void
  onCompartilhar: (tarefa: any) => void
  onExcluir: (tarefa: any) => void
  onSubtarefasAtualizadas?: (t: any) => void
  chatMsgs?: any[]
  chatErro?: string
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

function fmtDataCompleta(d?: string): string {
  if (!d) return 'Sem prazo'
  const s = String(d).slice(0, 10)
  const p = s.split('-')
  if (p.length !== 3) return 'Sem prazo'
  return p[2] + '/' + p[1] + '/' + p[0]
}

function contarItens(arr: any[]): number {
  return Array.isArray(arr) ? arr.length : 0
}

const T = {
  text: '#1F2937',
  muted: '#6B7280',
  border: '#E5E7EB',
  card: '#FFFFFF',
  input: '#F9FAFB',
  nav: '#1B5E20',
  pos: '#15803D',
  neg: '#B91C1C',
  tintGreen: '#F0FDF4',
}

//__APPEND__
