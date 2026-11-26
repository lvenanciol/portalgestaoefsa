import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Loader2,
  LayoutDashboard,
  Briefcase,
  BarChart3,
  LineChart,
  FileText,
  CalendarDays,
  FolderKanban,
  Users,
  Mail,
  FileCheck2,
  ChartColumnBig,
  Sparkles,
  ListTree,
  ShieldCheck,
  Settings,
  Plug,
  Database,
  MessageCircle,
  Compass,
  Navigation,
  Stethoscope,
  GitBranch,
  Target,
  ListChecks,
  TrendingUp,
  Home,
  ArrowRight,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { usePermissoes } from '@/hooks/use-permissoes'
import { menuVisivel } from '@/services/permissoes-service'

/**
 * TELA INÍCIO — conceito do painel admin do Foldbox (26/11/2026)
 *
 * Pedido do dono: "TELA INÍCIO: deve exibir cards com o nome da seção e
 * listando as telas existentes com seus ícones à esquerda do nome da tela".
 *
 * Estrutura: um card por SEÇÃO da árvore de menus. Dentro do card, a lista das
 * telas daquela seção, cada uma com o ícone à esquerda e o nome à direita.
 * Clicar no nome navega. As telas vêm da coleção `menus` (a MESMA fonte da
 * sidebar e da Árvore de Menus), então criar uma tela nova no CRUD já a faz
 * aparecer aqui — não existe lista paralela para sair de sincronia.
 *
 * Respeita permissão: a tela que o grupo não pode ver não aparece.
 */

interface MenuRec {
  id: string
  titulo?: string
  rota?: string
  secao?: string
  icone?: string
  ordem?: number
  ativo?: boolean
  // marcadores da Árvore de Menus (migração 0091)
  central?: boolean
  inicio?: boolean
}

// O ícone recebe `className` E `style` (a cor do ícone vem por style).
// Tipar só com className fazia o TS recusar a chamada (TS2769).
type IconeLucide = React.ComponentType<{
  className?: string
  style?: React.CSSProperties
}>

const ICONES: Record<string, IconeLucide> = {
  dashboard: LayoutDashboard,
  briefcase: Briefcase,
  'bar-chart': BarChart3,
  'line-chart': LineChart,
  'file-text': FileText,
  calendar: CalendarDays,
  folder: FolderKanban,
  users: Users,
  mail: Mail,
  'file-check': FileCheck2,
  chart: ChartColumnBig,
  sparkles: Sparkles,
  'list-tree': ListTree,
  shield: ShieldCheck,
  settings: Settings,
  plug: Plug,
  database: Database,
  message: MessageCircle,
  navigation: Navigation,
  search: Stethoscope,
  'git-branch': GitBranch,
  target: Target,
  'list-check': ListChecks,
  'trending-up': TrendingUp,
  compass: Compass,
}

// Mesma ordem da sidebar — o Início não pode contradizer o menu.
const ORDEM_SECOES = [
  'PLANO ESTRATÉGICO',
  'LL5',
  'GESTÃO',
  'OPERAÇÃO',
  'RELACIONAMENTO',
  'PLATAFORMA',
  'INTEGRAÇÕES',
]

export default function InicioPage() {
  const navigate = useNavigate()
  const { permissoes, carregando } = usePermissoes()
  const [menus, setMenus] = useState<MenuRec[] | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const r = await pb.collection('menus').getFullList()
        if (vivo) setMenus(r as unknown as MenuRec[])
      } catch (e) {
        if (vivo) setErro('Não foi possível carregar as telas.')
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  const secoes = useMemo(() => {
    if (!menus) return []
    const porSecao: Record<string, MenuRec[]> = {}
    // ==================================================================
    // FILTRO PELO CHECKBOX "INÍCIO" (26/11/2026 — decisão do dono)
    //
    // Antes o Início mostrava TODAS as telas. Agora ele obedece à marcação
    // feita na Árvore de Menus, igual à Central de Controle — só entra a tela
    // com o checkbox "Início" marcado.
    //
    // REGRA DE TRANSIÇÃO: se NENHUMA tela estiver marcada, o Início continua
    // mostrando todas (senão a tela ficaria vazia no primeiro acesso, antes
    // de alguém configurar). Assim que a primeira marcação existir, o filtro
    // passa a valer integralmente.
    // ==================================================================
    const algumaMarcada = menus.some((m) => !!m.inicio && !!m.ativo && !!m.rota)
    for (const m of menus) {
      if (!m.ativo || !m.rota) continue
      if (algumaMarcada && !m.inicio) continue
      // permissão: só entra o que o grupo pode abrir
      if (!menuVisivel(permissoes, m.rota)) continue
      const sec = (m.secao || 'OUTROS').toUpperCase()
      if (!porSecao[sec]) porSecao[sec] = []
      porSecao[sec].push(m)
    }
    const ordenadas = Object.keys(porSecao).sort((a, b) => {
      const ia = ORDEM_SECOES.indexOf(a)
      const ib = ORDEM_SECOES.indexOf(b)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
    return ordenadas.map((s) => ({
      titulo: s,
      telas: porSecao[s].sort((a, b) => (a.ordem || 99) - (b.ordem || 99)),
    }))
  }, [menus, permissoes])

  const totalTelas = secoes.reduce((a, s) => a + s.telas.length, 0)

  if (carregando || menus === null)
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )

  return (
    <div className="p-4 md:p-6 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Home className="h-5 w-5" style={{ color: '#14532d' }} />
            Início
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {totalTelas} tela{totalTelas === 1 ? '' : 's'} em {secoes.length} grupo
            {secoes.length === 1 ? '' : 's'} — clique para abrir.
            <span className="block text-[11px] text-gray-400 mt-0.5">
              Definido em Árvore de Menus → coluna “Início”
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/central-controle')}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12px] font-semibold text-white transition-colors"
          style={{ background: '#14532d' }}
        >
          Ir para a Central de Controle
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {erro && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700">
          {erro}
        </div>
      )}

      {secoes.length === 0 && !erro && (
        <p className="text-center text-[13px] text-gray-400 py-16">
          Nenhuma tela disponível para o seu grupo.
        </p>
      )}

      {/* Um card por SEÇÃO */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {secoes.map((s) => (
          <div
            key={s.titulo}
            className="bg-white rounded-xl border flex flex-col overflow-hidden"
            style={{ borderColor: '#e5e7eb' }}
          >
            <div
              className="px-4 py-2.5 border-b flex items-center justify-between"
              style={{ borderColor: '#f3f4f6', background: '#fafafa' }}
            >
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                {s.titulo}
              </h2>
              <span className="text-[10px] font-semibold text-gray-400 tabular-nums">
                {s.telas.length}
              </span>
            </div>
            <div className="p-1.5 flex-1">
              {s.telas.map((t) => {
                const Icon = ICONES[t.icone || ''] || FileText
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => navigate(t.rota || '/')}
                    className="group w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-gray-50 transition-colors"
                  >
                    <Icon className="h-4 w-4 shrink-0" style={{ color: '#14532d' }} />
                    <span className="text-[12.5px] text-gray-800 truncate flex-1">{t.titulo}</span>
                    <ArrowRight
                      className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      style={{ color: '#9ca3af' }}
                    />
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
