import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Loader2,
  LayoutGrid,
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
  Navigation,
  Stethoscope,
  GitBranch,
  Target,
  ListChecks,
  TrendingUp,
  Compass,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { usePermissoes } from '@/hooks/use-permissoes'
import { menuVisivel } from '@/services/permissoes-service'

/**
 * CENTRAL DE CONTROLE — conceito do painel admin do Foldbox (26/11/2026)
 *
 * Pedido do dono: "deve exibir ícones e telas que estejam com o checkbox
 * 'central' marcados na linha da tela na tela Árvore de Menus".
 *
 * Portanto esta tela NÃO decide o que mostrar: ela obedece à marcação feita na
 * Árvore de Menus (coluna `central` da coleção `menus`). Uma tela entra aqui
 * quando alguém marcou o checkbox; sai quando desmarca. Sem marcação, mostra o
 * estado vazio explicando onde marcar — nunca uma lista inventada.
 *
 * Diferença para o Início: o Início é a vitrine completa (todas as seções);
 * aqui é o recorte de trabalho, o que a pessoa usa no dia a dia.
 */

interface MenuRec {
  id: string
  titulo?: string
  rota?: string
  secao?: string
  icone?: string
  ordem?: number
  ativo?: boolean
  central?: boolean
}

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

export default function CentralControlePage() {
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
        if (vivo) setErro('Não foi possível carregar as telas marcadas.')
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  // Só entra o que está marcado como `central` E o grupo pode abrir
  const marcadas = (menus || [])
    .filter((m) => !!m.central && !!m.ativo && !!m.rota)
    .filter((m) => menuVisivel(permissoes, m.rota!))
    .sort((a, b) => {
      const s = (a.secao || '').localeCompare(b.secao || '')
      if (s !== 0) return s
      return (a.ordem || 99) - (b.ordem || 99)
    })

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
            <LayoutGrid className="h-5 w-5" style={{ color: '#14532d' }} />
            Central de Controle
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {marcadas.length} tela{marcadas.length === 1 ? '' : 's'} marcada
            {marcadas.length === 1 ? '' : 's'} · definidas em Árvore de Menus → coluna “Central”
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/inicio')}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12px] font-semibold border transition-colors hover:bg-gray-50"
          style={{ borderColor: '#d1d5db', color: '#374151' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Início
        </button>
      </div>

      {erro && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700">
          {erro}
        </div>
      )}

      {marcadas.length === 0 && !erro && (
        <div
          className="bg-white rounded-xl border p-8 text-center"
          style={{ borderColor: '#e5e7eb' }}
        >
          <LayoutGrid className="h-8 w-8 mx-auto mb-2" style={{ color: '#d1d5db' }} />
          <p className="text-[13px] font-semibold text-gray-700">
            Nenhuma tela marcada como Central de Controle
          </p>
          <p className="text-[12px] text-gray-500 mt-1 max-w-md mx-auto leading-relaxed">
            Abra <strong>Plataforma → Árvore de Menus</strong> e marque o checkbox
            <strong> “Central”</strong> na linha das telas que devem aparecer aqui. A tela respeita
            exatamente essa marcação.
          </p>
          <button
            type="button"
            onClick={() => navigate('/menus')}
            className="mt-3 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold text-white"
            style={{ background: '#14532d' }}
          >
            Abrir Árvore de Menus
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Cards das telas marcadas */}
      {marcadas.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {marcadas.map((m) => {
            const Icon = ICONES[m.icone || ''] || FileText
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => navigate(m.rota || '/')}
                className="group bg-white rounded-xl border p-4 text-left transition-all hover:shadow-md"
                style={{ borderColor: '#e5e7eb' }}
              >
                <div className="flex items-start gap-3">
                  <span
                    className="inline-flex items-center justify-center h-10 w-10 rounded-lg shrink-0"
                    style={{ background: '#f0fdf4', color: '#14532d' }}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold text-gray-900 truncate">{m.titulo}</div>
                    <div className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">
                      {m.secao}
                    </div>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-1"
                    style={{ color: '#9ca3af' }}
                  />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
