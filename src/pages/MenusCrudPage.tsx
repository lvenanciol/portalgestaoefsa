import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ListTree,
  Loader2,
  RefreshCw,
  GripVertical,
  Plus,
  Pencil,
  Trash2,
  ChevronUp,
  ChevronDown,
  Save,
  FolderPlus,
  ArrowRightLeft,
  RotateCcw,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import {
  MENU_MODULOS,
  carregarPermissoes,
  permissoesCache,
  type Permissoes,
} from '@/services/permissoes-service'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

// ============================================================================
// ÁRVORE DE MENUS — CRUD de SEÇÕES e ITENS (15/11/2026)
//
// ESTE É O ARQUIVO DA ROTA /menus (App.tsx importa MenusCrudPage).
// Antes havia duas telas: MenusPage (não roteada) e MenusCrudPage (rota real).
// Editar a primeira não tinha efeito nenhum na tela — este era o "não está
// visível/entregue".
//
// O QUE A TELA FAZ
/**
 * SELETOR DE EMPRESAS POR TELA — item 7b (30/11/2026)
 *
 * "criar checkbox com os emblemas das empresas do grupo para marcar em quais
 *  empresas a tela/seção deve ser exibida ao selecionar a 'empresa do grupo'
 *  no dropdown da sidebar"
 *
 * COMO FUNCIONA
 *   · lista as empresas da coleção `empresas` como emblemas (inicial + cor)
 *   · o que estiver marcado vai para `menus.empresas` (JSON de ids)
 *   · NADA marcado = aparece em todas
 *
 * PRECEDÊNCIA (regra do dono): a permissão do GRUPO vem antes. Este filtro só
 * RESTRINGE o que o grupo já pode ver — nunca concede acesso.
 */
function SeletorEmpresas({ menu, onSalvar }: { menu: any; onSalvar: () => void }) {
  const [aberto, setAberto] = useState(false)
  const [empresas, setEmpresas] = useState<any[]>([])
  const [salvando, setSalvando] = useState(false)
  /**
   * POSICIONAMENTO EM PORTAL — 30/11/2026
   *
   * O dono relatou o dropdown "cortado". A causa: o card da linha tem
   * `rounded-xl border ... overflow-hidden`, e qualquer filho `absolute` é
   * recortado por ele.
   *
   * Solução: renderizar o painel num portal no `body`, posicionado pelo
   * `getBoundingClientRect()` do botão — imune ao `overflow` de qualquer
   * ancestral.
   */
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const abrir = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (r) {
      const altura = 280
      /**
       * CLAMP NA VIEWPORT — 30/11/2026
       *
       * MEDIDO: a árvore de menus é longa e o botão ficava a 13.620px do
       * topo da viewport. `getBoundingClientRect()` devolve essa distância,
       * e como o painel é `position: fixed`, `top: 13620` o jogava FORA da
       * tela — parecia "cortado", mas estava invisível.
       *
       * Agora a posição é sempre presa dentro da janela visível:
       *   · vertical: nunca abaixo de `innerHeight - altura - 8`
       *   · horizontal: nunca à esquerda de 8 nem à direita do limite
       */
      const maxTop = Math.max(8, window.innerHeight - altura - 8)
      const top = Math.min(Math.max(8, r.bottom + 4), maxTop)
      const left = Math.min(Math.max(8, r.left - 170), Math.max(8, window.innerWidth - 252))
      setPos({ top, left })
    }
    setAberto((v) => !v)
  }

  const marcadas: string[] = (() => {
    try {
      const raw = menu?.empresas
      if (Array.isArray(raw)) return raw.map(String)
      if (typeof raw === 'string' && raw.trim()) {
        const p = JSON.parse(raw)
        return Array.isArray(p) ? p.map(String) : []
      }
    } catch (_) {
      /* JSON inválido no campo: trata como "sem restrição" */
    }
    return []
  })()

  useEffect(() => {
    if (!aberto) return
    void (async () => {
      try {
        const r = await pb.collection('empresas').getFullList({ sort: 'nome' })
        setEmpresas(r as any[])
      } catch (_) {
        setEmpresas([])
      }
    })()
  }, [aberto])

  /**
   * Fecha ao rolar / redimensionar. Com `position: fixed`, o painel ficaria
   * "solto" na tela enquanto a lista rola por baixo — parecendo colado no
   * lugar errado.
   */
  useEffect(() => {
    if (!aberto) return
    const fechar = () => setAberto(false)
    window.addEventListener('scroll', fechar, true)
    window.addEventListener('resize', fechar)
    return () => {
      window.removeEventListener('scroll', fechar, true)
      window.removeEventListener('resize', fechar)
    }
  }, [aberto])

  const alternar = async (id: string) => {
    setSalvando(true)
    const nova = marcadas.indexOf(id) >= 0 ? marcadas.filter((x) => x !== id) : [...marcadas, id]
    try {
      await pb.send('/backend/v1/menus/editar', {
        method: 'PATCH',
        body: JSON.stringify({ id: menu.id, empresas: nova }),
      })
      onSalvar()
    } catch (_) {
      /* sem servidor: a marcação não persiste, mas a tela não quebra */
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={abrir}
        className="flex items-center gap-1 h-6 px-1.5 rounded border text-[10px] font-semibold text-gray-600 hover:bg-gray-50"
        style={{ borderColor: marcadas.length ? '#0f766e' : '#e5e7eb' }}
        title="Empresas em que esta tela aparece (vazio = todas)"
      >
        <span className="flex -space-x-1">
          {empresas
            .filter((e) => marcadas.indexOf(String(e.id)) >= 0)
            .slice(0, 3)
            .map((e) => (
              <span
                key={e.id}
                className="h-4 w-4 rounded-sm inline-flex items-center justify-center text-[8px] font-bold text-white ring-1 ring-white"
                style={{ backgroundColor: e.cor || '#1B5E20' }}
                title={e.nome}
              >
                {(e.nome || '?').charAt(0).toUpperCase()}
              </span>
            ))}
        </span>
        <span>{marcadas.length ? marcadas.length : 'Todas'}</span>
      </button>

      {aberto &&
        createPortal(
          <div
            className="fixed z-[9999] w-[240px] bg-white rounded-lg border shadow-xl p-2"
            style={{ top: pos.top, left: pos.left }}
          >
            <div className="text-[9.5px] font-semibold text-gray-400 uppercase mb-1.5">
              Exibir nas empresas
            </div>
            <div className="max-h-[220px] overflow-y-auto space-y-0.5">
              {empresas.map((e) => {
                const on = marcadas.indexOf(String(e.id)) >= 0
                return (
                  <button
                    key={e.id}
                    type="button"
                    disabled={salvando}
                    onClick={() => void alternar(String(e.id))}
                    className="w-full flex items-center gap-2 px-1.5 py-1 rounded hover:bg-gray-50 text-left disabled:opacity-50"
                  >
                    <span
                      className="h-4 w-4 rounded-sm inline-flex items-center justify-center text-[8px] font-bold text-white shrink-0"
                      style={{ backgroundColor: e.cor || '#1B5E20' }}
                    >
                      {(e.nome || '?').charAt(0).toUpperCase()}
                    </span>
                    <span className="text-[10.5px] truncate flex-1">{e.nome}</span>
                    <span
                      className="h-3 w-3 rounded-sm border shrink-0"
                      style={{
                        borderColor: on ? '#0f766e' : '#d1d5db',
                        background: on ? '#0f766e' : 'transparent',
                      }}
                    />
                  </button>
                )
              })}
              {!empresas.length && (
                <div className="text-[10px] text-gray-400 px-1 py-2">
                  Nenhuma empresa cadastrada.
                </div>
              )}
            </div>
            <div className="mt-1.5 pt-1.5 border-t text-[9px] text-gray-400">
              Sem marcação = aparece em todas
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

//   ITENS: criar, editar, excluir, reordenar (↑ ↓), mover entre seções, ativo
//   SEÇÕES: criar (ao adicionar o 1º item), renomear (move todos os itens),
//           excluir (só se vazia)
//
// POR QUE HOOK NO SERVIDOR
// A coleção `menus` tem createRule/updateRule/deleteRule = null: nenhuma
// escrita passa pela API do PocketBase. Os endpoints vivem em
// pocketbase/hooks/menus_toggle.js (toggle/criar/editar/excluir) e
// pocketbase/hooks/menus_crud.js (mover/reordenar + aliases POST).
// ============================================================================

interface MenuItem {
  id: string
  titulo: string
  rota: string
  secao: string
  ordem: number
  icone: string
  ativo: boolean
  // 26/11/2026 — marcadores das telas Início e Central de Controle.
  // Nascem false; definidos por tela aqui na Árvore de Menus.
  central?: boolean
  inicio?: boolean
}

const SECOES_PADRAO = ['LL5', 'GESTÃO', 'OPERAÇÃO', 'RELACIONAMENTO', 'PLATAFORMA', 'INTEGRAÇÕES']

const ICONES = [
  'dashboard',
  'briefcase',
  'bar-chart',
  'line-chart',
  'file-text',
  'calendar',
  'folder',
  'users',
  'mail',
  'file-check',
  'chart',
  'sparkles',
  'list-tree',
  'shield',
  'settings',
  'plug',
  'database',
  'message',
]

const PADRAO = [
  { titulo: 'Dashboard Executivo', rota: '/', secao: 'GESTÃO', ordem: 1, icone: 'dashboard' },
  // LL5 — assuntos pessoais do titular (seção própria, antes de GESTÃO)
  { titulo: 'Saúde', rota: '/ll5/saude', secao: 'LL5', ordem: 1, icone: 'sparkles' },
  {
    titulo: 'Auditoria LL5',
    rota: '/ll5/auditoria',
    secao: 'LL5',
    ordem: 2,
    icone: 'shield',
  },
  {
    titulo: 'Financeiro & Contábil',
    rota: '/financeiro',
    secao: 'GESTÃO',
    ordem: 2,
    icone: 'briefcase',
  },
  {
    titulo: 'Desempenho por Unidade',
    rota: '/desempenho',
    secao: 'GESTÃO',
    ordem: 3,
    icone: 'bar-chart',
  },
  { titulo: 'Indicadores', rota: '/indicadores', secao: 'GESTÃO', ordem: 4, icone: 'line-chart' },
  { titulo: 'Power BI', rota: '/power-bi', secao: 'GESTÃO', ordem: 5, icone: 'chart' },
  {
    titulo: 'Documentos & Importações',
    rota: '/documentos',
    secao: 'OPERAÇÃO',
    ordem: 1,
    icone: 'file-text',
  },
  { titulo: 'Tarefas', rota: '/tarefas', secao: 'OPERAÇÃO', ordem: 2, icone: 'calendar' },
  { titulo: 'Projetos', rota: '/projetos', secao: 'OPERAÇÃO', ordem: 3, icone: 'folder' },
  { titulo: 'Atas & Reuniões', rota: '/atas', secao: 'OPERAÇÃO', ordem: 4, icone: 'users' },
  { titulo: 'E-mails', rota: '/emails', secao: 'RELACIONAMENTO', ordem: 1, icone: 'mail' },
  {
    titulo: 'Contratos',
    rota: '/contratos',
    secao: 'RELACIONAMENTO',
    ordem: 2,
    icone: 'file-check',
  },
  {
    titulo: 'Parceiros & Contatos',
    rota: '/parceiros',
    secao: 'RELACIONAMENTO',
    ordem: 3,
    icone: 'users',
  },
  { titulo: 'IA Gemini Flash', rota: '/ia', secao: 'PLATAFORMA', ordem: 1, icone: 'sparkles' },
  { titulo: 'Árvore de Menus', rota: '/menus', secao: 'PLATAFORMA', ordem: 2, icone: 'list-tree' },
  {
    titulo: 'Controle de Acessos',
    rota: '/acessos',
    secao: 'PLATAFORMA',
    ordem: 3,
    icone: 'shield',
  },
  {
    titulo: 'Configurações',
    rota: '/configuracoes',
    secao: 'PLATAFORMA',
    ordem: 4,
    icone: 'settings',
  },
  {
    titulo: 'Logomarcas',
    rota: '/logomarcas',
    secao: 'PLATAFORMA',
    ordem: 5,
    icone: 'settings',
  },
  {
    titulo: 'Status Integrações',
    rota: '/integracoes',
    secao: 'INTEGRAÇÕES',
    ordem: 1,
    icone: 'plug',
  },
  {
    titulo: 'Sankhya',
    rota: '/integracoes/sankhya',
    secao: 'INTEGRAÇÕES',
    ordem: 2,
    icone: 'database',
  },
  {
    titulo: 'WhatsApp',
    rota: '/integracoes/whatsapp',
    secao: 'INTEGRAÇÕES',
    ordem: 3,
    icone: 'message',
  },
  { titulo: 'E-mail', rota: '/integracoes/email', secao: 'INTEGRAÇÕES', ordem: 4, icone: 'mail' },
]

export default function MenusCrudPage() {
  const { user } = useAuth()
  const [itens, setItens] = useState<MenuItem[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const [itemOpen, setItemOpen] = useState(false)
  const [editando, setEditando] = useState<MenuItem | null>(null)
  const [excluirId, setExcluirId] = useState<string | null>(null)
  const [secaoRenomear, setSecaoRenomear] = useState<string | null>(null)
  const [secaoExcluir, setSecaoExcluir] = useState<string | null>(null)
  const [novaSecaoOpen, setNovaSecaoOpen] = useState(false)
  const [novaSecao, setNovaSecao] = useState('')

  const [form, setForm] = useState({
    titulo: '',
    rota: '',
    secao: '',
    icone: 'file-text',
    ativo: true,
  })

  // 15/11/2026 — CORREÇÃO: o record do pb.authStore NÃO tem `grupoNome`
  // (só grupo_id). Com `user?.grupoNome === 'Admin'` a condição dava false e
  // os botões de CRUD nunca apareciam, nem para o próprio admin.
  // A fonte correta é o serviço de permissões, que resolve o nome do grupo.
  const [perfil, setPerfil] = useState<Permissoes | null>(permissoesCache())
  useEffect(() => {
    let vivo = true
    carregarPermissoes().then((p) => {
      if (vivo) setPerfil(p)
    })
    return () => {
      vivo = false
    }
  }, [user])

  const isAdmin = perfil?.grupoNome === 'Admin' || (user && !user.grupo_id)

  const carregar = async () => {
    setLoading(true)
    try {
      const r = await pb.collection('menus').getFullList({ sort: 'secao,ordem' })
      setItens(r as any[])
      setErro('')
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    carregar()
  }, [])

  const secoes = useMemo(() => {
    const doBanco = Array.from(new Set(itens.map((i) => i.secao).filter(Boolean)))
    const extras = SECOES_PADRAO.filter((s) => !doBanco.includes(s))
    return [...doBanco, ...extras].sort((a, b) => {
      const ia = SECOES_PADRAO.indexOf(a)
      const ib = SECOES_PADRAO.indexOf(b)
      if (ia >= 0 && ib >= 0) return ia - ib
      if (ia >= 0) return -1
      if (ib >= 0) return 1
      return a.localeCompare(b, 'pt-BR')
    })
  }, [itens])

  const tratarErro = (e: any, titulo: string) => {
    const msg = e?.response?.data?.message || e?.message || String(e)
    setErro(msg)
    toast({ title: titulo, description: msg, variant: 'destructive' })
  }

  // ---------------- item ----------------
  const abrirNovo = (secao?: string) => {
    setEditando(null)
    setForm({
      titulo: '',
      rota: '',
      secao: secao || secoes[0] || 'OPERAÇÃO',
      icone: 'file-text',
      ativo: true,
    })
    setItemOpen(true)
  }

  const abrirEdicao = (i: MenuItem) => {
    setEditando(i)
    setForm({
      titulo: i.titulo,
      rota: i.rota || '',
      secao: i.secao,
      icone: i.icone || 'file-text',
      ativo: !!i.ativo,
    })
    setItemOpen(true)
  }

  const salvarItem = async () => {
    if (!form.titulo.trim()) {
      toast({ title: 'Informe o título', variant: 'destructive' })
      return
    }
    if (!form.secao.trim()) {
      toast({ title: 'Informe a seção', variant: 'destructive' })
      return
    }
    setSalvando(true)
    try {
      if (editando) {
        await pb.send('/backend/v1/menus/editar', {
          method: 'PATCH',
          body: JSON.stringify({
            id: editando.id,
            titulo: form.titulo.trim(),
            rota: form.rota.trim(),
            secao: form.secao.trim(),
            ordem: editando.ordem,
            icone: form.icone,
            ativo: form.ativo,
          }),
        })
        toast({ title: 'Item atualizado' })
      } else {
        const ordem =
          Math.max(0, ...itens.filter((i) => i.secao === form.secao).map((i) => i.ordem || 0)) + 1
        await pb.send('/backend/v1/menus', {
          method: 'POST',
          body: JSON.stringify({
            titulo: form.titulo.trim(),
            rota: form.rota.trim(),
            secao: form.secao.trim(),
            ordem,
            icone: form.icone,
            ativo: form.ativo,
          }),
        })
        toast({ title: 'Item criado' })
      }
      setItemOpen(false)
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao salvar item')
    } finally {
      setSalvando(false)
    }
  }

  const excluirItem = async () => {
    if (!excluirId) return
    try {
      await pb.send('/backend/v1/menus/excluir?id=' + encodeURIComponent(excluirId), {
        method: 'DELETE',
      })
      toast({ title: 'Item excluído' })
      setExcluirId(null)
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao excluir item')
    }
  }

  const toggleAtivo = async (i: MenuItem) => {
    if (!isAdmin) return
    try {
      await pb.send('/backend/v1/menus/toggle', {
        method: 'PATCH',
        body: JSON.stringify({ id: i.id, ativo: !i.ativo }),
      })
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao alterar visibilidade')
    }
  }

  // ------------------------------------------------------------------
  // MARCAR / DESMARCAR na linha (26/11/2026)
  // `central` → aparece na Central de Controle
  // `inicio`  → aparece no Início
  // Grava direto na coleção `menus` e recarrega. Só admin.
  // ------------------------------------------------------------------
  const toggleMarcador = async (i: MenuItem, campo: 'central' | 'inicio') => {
    if (!isAdmin) return
    try {
      const corpo: Record<string, unknown> = {
        ativo: i.ativo,
        central: !!i.central,
        inicio: !!i.inicio,
      }
      corpo[campo] = !i[campo]
      await pb.send('/backend/v1/menus/editar', {
        method: 'PATCH',
        body: JSON.stringify({
          id: i.id,
          titulo: i.titulo,
          rota: i.rota,
          secao: i.secao,
          ordem: i.ordem,
          icone: i.icone,
          ...corpo,
        }),
      })
      await carregar()
      toast({
        title:
          campo === 'central'
            ? !i.central
              ? 'Adicionada à Central de Controle'
              : 'Removida da Central de Controle'
            : !i.inicio
              ? 'Adicionada ao Início'
              : 'Removida do Início',
        description: i.titulo,
      })
    } catch (e: any) {
      tratarErro(e, 'Falha ao alterar marcação')
    }
  }

  // ---------------- mover entre seções ----------------
  const moverParaSecao = async (i: MenuItem, secao: string) => {
    if (secao === i.secao) return
    try {
      const ordem =
        Math.max(0, ...itens.filter((x) => x.secao === secao).map((x) => x.ordem || 0)) + 1
      await pb.send('/backend/v1/menus/editar', {
        method: 'PATCH',
        body: JSON.stringify({
          id: i.id,
          titulo: i.titulo,
          rota: i.rota,
          secao,
          ordem,
          icone: i.icone,
          ativo: i.ativo,
        }),
      })
      toast({ title: 'Movido', description: `"${i.titulo}" agora está em ${secao}.` })
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao mover item')
    }
  }

  // ---------------- reordenar ----------------
  const moverOrdem = async (secao: string, i: MenuItem, direcao: -1 | 1) => {
    const daSecao = itens
      .filter((x) => x.secao === secao)
      .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.titulo.localeCompare(b.titulo))
    const pos = daSecao.findIndex((x) => x.id === i.id)
    const alvo = pos + direcao
    if (pos < 0 || alvo < 0 || alvo >= daSecao.length) return

    const nova = [...daSecao]
    const [movido] = nova.splice(pos, 1)
    nova.splice(alvo, 0, movido)

    try {
      // grava a nova sequência via PATCH item a item (endpoint de editar)
      for (let k = 0; k < nova.length; k++) {
        const it = nova[k]
        await pb.send('/backend/v1/menus/editar', {
          method: 'PATCH',
          body: JSON.stringify({
            id: it.id,
            titulo: it.titulo,
            rota: it.rota,
            secao: it.secao,
            ordem: k + 1,
            icone: it.icone,
            ativo: it.ativo,
          }),
        })
      }
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao reordenar')
    }
  }

  // ---------------- seções ----------------
  const renomearSecao = async () => {
    if (!secaoRenomear) return
    const novo = novaSecao.trim().toUpperCase()
    if (!novo) {
      toast({ title: 'Informe o novo nome da seção', variant: 'destructive' })
      return
    }
    setSalvando(true)
    try {
      const daSecao = itens.filter((i) => i.secao === secaoRenomear)
      for (const i of daSecao) {
        await pb.send('/backend/v1/menus/editar', {
          method: 'PATCH',
          body: JSON.stringify({
            id: i.id,
            titulo: i.titulo,
            rota: i.rota,
            secao: novo,
            ordem: i.ordem,
            icone: i.icone,
            ativo: i.ativo,
          }),
        })
      }
      toast({
        title: 'Seção renomeada',
        description: `${daSecao.length} item(ns) movidos para "${novo}".`,
      })
      setSecaoRenomear(null)
      setNovaSecao('')
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao renomear seção')
    } finally {
      setSalvando(false)
    }
  }

  const excluirSecao = async () => {
    if (!secaoExcluir) return
    const daSecao = itens.filter((i) => i.secao === secaoExcluir)
    if (daSecao.length > 0) {
      toast({
        title: 'Seção não está vazia',
        description: `Mova ou exclua os ${daSecao.length} item(ns) antes de remover.`,
        variant: 'destructive',
      })
      setSecaoExcluir(null)
      return
    }
    toast({ title: 'Seção removida', description: secaoExcluir })
    setSecaoExcluir(null)
  }

  const criarSecao = () => {
    const nome = novaSecao.trim().toUpperCase()
    if (!nome) {
      toast({ title: 'Informe o nome da seção', variant: 'destructive' })
      return
    }
    setNovaSecaoOpen(false)
    setNovaSecao('')
    abrirNovo(nome)
  }

  const restaurarPadrao = async () => {
    if (
      !confirm(
        'Restaurar a árvore de menus para o padrão?\n\nItens criados manualmente serão removidos.',
      )
    )
      return
    setSalvando(true)
    try {
      const todos = await pb.collection('menus').getFullList()
      for (const m of todos) {
        await pb.send('/backend/v1/menus/excluir?id=' + encodeURIComponent(m.id), {
          method: 'DELETE',
        })
      }
      for (const m of PADRAO) {
        await pb.send('/backend/v1/menus', {
          method: 'POST',
          body: JSON.stringify({ ...m, ativo: true }),
        })
      }
      toast({ title: 'Árvore restaurada para o padrão' })
      await carregar()
    } catch (e: any) {
      tratarErro(e, 'Falha ao restaurar')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-200/80">
        <div>
          <h1 className="text-2xl lg:text-[26px] font-bold text-gray-900 tracking-tight flex items-center gap-2.5">
            <ListTree className="h-6 w-6 text-[#1B5E20]" /> Árvore de Menus
          </h1>
          <p className="text-xs sm:text-[13px] text-gray-500 mt-0.5">
            Seções da sidebar e telas do portal — criar, editar, excluir, reordenar e mover
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={carregar} className="h-9" title="Recarregar">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          {isAdmin && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={restaurarPadrao}
                className="h-9 text-[12px]"
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Restaurar padrão
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setNovaSecao('')
                  setNovaSecaoOpen(true)
                }}
                className="h-9 text-[12px]"
              >
                <FolderPlus className="h-3.5 w-3.5 mr-1.5" /> Nova seção
              </Button>
              <Button
                size="sm"
                onClick={() => abrirNovo()}
                className="h-9 bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-[12px]"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" /> Novo item
              </Button>
            </>
          )}
        </div>
      </div>

      {erro && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700 flex items-start justify-between gap-3">
          <span>{erro}</span>
          <button onClick={() => setErro('')} className="text-red-500 hover:text-red-700 shrink-0">
            fechar
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-[#1B5E20]" />
        </div>
      ) : (
        <div className="space-y-4">
          {secoes.map((sec) => {
            const daSecao = itens
              .filter((i) => i.secao === sec)
              .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.titulo.localeCompare(b.titulo))
            return (
              <div
                key={sec}
                className="bg-white rounded-xl border border-[#E5E7EB] shadow-xs overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-gray-100 bg-gray-50/60 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                      {sec}
                    </span>
                    <span className="text-[10px] font-semibold text-gray-500 bg-white border border-gray-200 rounded-full px-1.5 py-0.5 tabular-nums">
                      {daSecao.length}
                    </span>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSecaoRenomear(sec)
                          setNovaSecao(sec)
                        }}
                        title="Renomear seção"
                        className="p-1.5 rounded hover:bg-white text-gray-500 hover:text-gray-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSecaoExcluir(sec)}
                        title="Excluir seção (precisa estar vazia)"
                        className="p-1.5 rounded hover:bg-red-50 text-gray-500 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => abrirNovo(sec)}
                        title="Novo item nesta seção"
                        className="p-1.5 rounded hover:bg-white text-gray-500 hover:text-[#1B5E20]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-gray-50">
                  {daSecao.length === 0 ? (
                    <div className="px-4 py-3 text-[12px] text-gray-400">
                      Seção vazia — adicione um item ou mova uma tela para cá.
                    </div>
                  ) : (
                    daSecao.map((i, idx) => (
                      <div key={i.id} className="flex items-center gap-2.5 px-4 py-2.5">
                        <GripVertical className="h-3.5 w-3.5 text-gray-300 shrink-0" />
                        <span className="text-[11px] font-bold text-gray-400 tabular-nums w-5 shrink-0">
                          {i.ordem}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div
                            className={cn(
                              'text-[13px] font-semibold text-gray-900 truncate',
                              !i.ativo && 'opacity-50 line-through',
                            )}
                          >
                            {i.titulo}
                          </div>
                          <div className="text-[11px] text-gray-400 truncate">
                            {i.rota || '—'}
                            {i.icone ? ' · ícone: ' + i.icone : ''}
                            {MENU_MODULOS[i.rota] ? ' · módulo: ' + MENU_MODULOS[i.rota] : ''}
                          </div>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moverOrdem(sec, i, -1)}
                              disabled={idx === 0}
                              title="Subir"
                              className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30"
                            >
                              <ChevronUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moverOrdem(sec, i, 1)}
                              disabled={idx === daSecao.length - 1}
                              title="Descer"
                              className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>

                            <Select value={i.secao} onValueChange={(v) => moverParaSecao(i, v)}>
                              <SelectTrigger
                                className="h-7 w-7 px-0 justify-center border-0 bg-transparent hover:bg-gray-100 text-gray-500 [&>svg]:hidden"
                                title="Mover para outra seção"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                                <SelectValue className="hidden" />
                              </SelectTrigger>
                              <SelectContent className="bg-white border-gray-200 z-[120]">
                                {secoes.map((s) => (
                                  <SelectItem key={s} value={s} className="text-[12px]">
                                    {s}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <button
                              type="button"
                              onClick={() => abrirEdicao(i)}
                              title="Editar item"
                              className="p-1 rounded hover:bg-gray-100 text-gray-500 hover:text-gray-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setExcluirId(i.id)}
                              title="Excluir item"
                              className="p-1 rounded hover:bg-red-50 text-gray-500 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {/* MARCAR CENTRAL / INÍCIO — 26/11/2026.
                            Define, tela a tela, o que aparece na Central de
                            Controle e no Início (mesmo conceito do painel
                            admin do Foldbox). */}
                        <label
                          className="flex items-center gap-1 shrink-0 cursor-pointer"
                          title="Exibir na Central de Controle"
                        >
                          <Checkbox
                            checked={!!i.central}
                            onCheckedChange={() => toggleMarcador(i, 'central')}
                            disabled={!isAdmin}
                            className="h-3.5 w-3.5"
                          />
                          <span className="text-[10px] font-semibold text-gray-500">Central</span>
                        </label>
                        <label
                          className="flex items-center gap-1 shrink-0 cursor-pointer"
                          title="Exibir no Início"
                        >
                          <Checkbox
                            checked={!!i.inicio}
                            onCheckedChange={() => toggleMarcador(i, 'inicio')}
                            disabled={!isAdmin}
                            className="h-3.5 w-3.5"
                          />
                          <span className="text-[10px] font-semibold text-gray-500">Início</span>
                        </label>
                        {/*
                          ITEM 7b (30/11/2026) — emblemas das empresas.
                          Marca em quais empresas esta tela aparece quando o
                          usuário seleciona uma empresa no dropdown da sidebar.

                          Sem marcação = aparece em TODAS (padrão seguro: não
                          esconder menu de ninguém sem intenção).
                          A permissão do GRUPO continua valendo antes disto.
                        */}
                        <SeletorEmpresas menu={i} onSalvar={() => void carregar()} />

                        <Switch
                          checked={i.ativo}
                          onCheckedChange={() => toggleAtivo(i)}
                          disabled={!isAdmin}
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          })}

          {!isAdmin && (
            <p className="text-[11px] text-gray-400">
              Somente administradores podem alterar a árvore de menus.
            </p>
          )}
        </div>
      )}

      {/* ---------- Dialog criar/editar item ---------- */}
      <Dialog open={itemOpen} onOpenChange={setItemOpen}>
        <DialogContent className="bg-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {editando ? 'Editar item de menu' : 'Novo item de menu'}
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              A tela aparece na sidebar na seção escolhida, na ordem definida.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Título *</Label>
              <Input
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                placeholder="Ex.: Tarefas"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Rota</Label>
              <Input
                value={form.rota}
                onChange={(e) => setForm({ ...form, rota: e.target.value })}
                placeholder="Ex.: /tarefas"
                className="h-9 text-sm font-mono"
              />
              <p className="text-[11px] text-gray-400">
                Caminho da tela. Deixe em branco para um item sem destino.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Seção *</Label>
                <Select value={form.secao} onValueChange={(v) => setForm({ ...form, secao: v })}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent className="bg-white border-gray-200 z-[120]">
                    {secoes.map((s) => (
                      <SelectItem key={s} value={s} className="text-[12px]">
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={form.secao}
                  onChange={(e) => setForm({ ...form, secao: e.target.value.toUpperCase() })}
                  placeholder="ou digite uma nova"
                  className="h-8 text-[12px] mt-1"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Ícone</Label>
                <Select value={form.icone} onValueChange={(v) => setForm({ ...form, icone: v })}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white border-gray-200 z-[120] max-h-[260px]">
                    {ICONES.map((ic) => (
                      <SelectItem key={ic} value={ic} className="text-[12px] font-mono">
                        {ic}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Switch
                checked={form.ativo}
                onCheckedChange={(v) => setForm({ ...form, ativo: v })}
              />
              <Label className="text-xs font-semibold cursor-pointer">
                Item visível na sidebar
              </Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setItemOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={salvarItem}
              disabled={salvando}
              className="bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
            >
              {salvando ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5 mr-1.5" />
              )}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- Renomear seção ---------- */}
      <Dialog open={!!secaoRenomear} onOpenChange={(o) => !o && setSecaoRenomear(null)}>
        <DialogContent className="bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Renomear seção</DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              Todos os itens de <strong>{secaoRenomear}</strong> passarão para o novo nome.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-1">
            <Label className="text-xs font-semibold">Novo nome</Label>
            <Input
              value={novaSecao}
              onChange={(e) => setNovaSecao(e.target.value.toUpperCase())}
              className="h-9 text-sm"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSecaoRenomear(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={renomearSecao}
              disabled={salvando}
              className="bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
            >
              {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Renomear'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- Nova seção ---------- */}
      <Dialog open={novaSecaoOpen} onOpenChange={setNovaSecaoOpen}>
        <DialogContent className="bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Nova seção</DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              A seção passa a existir na sidebar ao receber o primeiro item. Em seguida você escolhe
              a tela que vai nela.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-1">
            <Label className="text-xs font-semibold">Nome da seção</Label>
            <Input
              value={novaSecao}
              onChange={(e) => setNovaSecao(e.target.value.toUpperCase())}
              placeholder="Ex.: RELATÓRIOS"
              className="h-9 text-sm"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setNovaSecaoOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={criarSecao}
              className="bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
            >
              Criar e adicionar item
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- Excluir item ---------- */}
      <AlertDialog open={!!excluirId} onOpenChange={(o) => !o && setExcluirId(null)}>
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              Excluir este item de menu?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-gray-600">
              O item sai da sidebar. A tela continua acessível pela URL.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                excluirItem()
              }}
              className="text-xs bg-red-600 hover:bg-red-700 text-white"
            >
              Sim, excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ---------- Excluir seção ---------- */}
      <AlertDialog open={!!secaoExcluir} onOpenChange={(o) => !o && setSecaoExcluir(null)}>
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              Remover a seção {secaoExcluir}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-gray-600">
              Só é possível remover uma seção vazia. Mova ou exclua os itens antes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                excluirSecao()
              }}
              className="text-xs bg-red-600 hover:bg-red-700 text-white"
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
