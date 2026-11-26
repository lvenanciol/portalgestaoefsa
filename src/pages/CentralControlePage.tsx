import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  LayoutGrid,
  Loader2,
  ClipboardList,
  AlertTriangle,
  FolderKanban,
  FileText,
  Users,
  ArrowRight,
  CalendarClock,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import { useRealtime } from '@/hooks/use-realtime'
import { cn } from '@/lib/utils'

/**
 * CENTRAL DE CONTROLE — 26/11/2026
 *
 * Pedido do dono: "crie como item da sidebar, igual à sidebar do painel admin
 * do Foldbox, um item 'Central de Controle' com o mesmo conceito".
 *
 * Conceito: uma tela de operação, não de indicadores. Reúne o que EXIGE AÇÃO
 * agora — tarefas atrasadas, tarefas da semana, alertas e volume por área —
 * com atalho direto para cada tela. Diferente do Início (que é pessoal, "o que
 * depende de você"), aqui o recorte é operacional e consolidado.
 *
 * REGRA DO DONO: nada é estimado. Cada número sai de uma consulta real; se a
 * coleção não responder, o cartão mostra "—" em vez de zero inventado.
 */

interface Tarefa {
  id: string
  titulo?: string
  status?: string
  status_kanban?: string
  prazo?: string
  empresa?: string
  responsavel_nome?: string
}

const n = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR')

// Data de hoje em ISO local (toISOString desloca o dia em UTC — regra conhecida)
const hojeISO = () => {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

export default function CentralControlePage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [tarefas, setTarefas] = useState<Tarefa[] | null>(null)
  const [atas, setAtas] = useState<number | null>(null)
  const [projetos, setProjetos] = useState<number | null>(null)
  const [documentos, setDocumentos] = useState<number | null>(null)
  const [parceiros, setParceiros] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)

  const carregar = async () => {
    setCarregando(true)
    // Cada coleção é independente: uma falha não pode zerar as outras
    // (lição de 11/11: Promise.all derrubava a tela inteira).
    const [rT, rA, rP, rD, rC] = await Promise.allSettled([
      pb.collection('tarefas').getFullList({ sort: 'prazo' }),
      pb.collection('atas_reunioes').getList(1, 1),
      pb.collection('projetos').getList(1, 1),
      pb.collection('documentos').getList(1, 1),
      pb.collection('parceiros').getList(1, 1),
    ])
    setTarefas(rT.status === 'fulfilled' ? (rT.value as unknown as Tarefa[]) : null)
    setAtas(rA.status === 'fulfilled' ? rA.value.totalItems : null)
    setProjetos(rP.status === 'fulfilled' ? rP.value.totalItems : null)
    setDocumentos(rD.status === 'fulfilled' ? rD.value.totalItems : null)
    setParceiros(rC.status === 'fulfilled' ? rC.value.totalItems : null)
    setCarregando(false)
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  useRealtime('tarefas', () => {
    void carregar()
  })

  // Derivados das tarefas — sem inventar: se a lista não veio, tudo fica null
  const resumo = useMemo(() => {
    if (!tarefas) return { abertas: null, atrasadas: null, semana: null, semPrazo: null }
    const hoje = hojeISO()
    const fim = new Date()
    fim.setDate(fim.getDate() + 7)
    const fimISO = `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, '0')}-${String(fim.getDate()).padStart(2, '0')}`

    const abertas = tarefas.filter(
      (t) => t.status !== 'concluida' && t.status_kanban !== 'concluido',
    )
    const atrasadas = abertas.filter((t) => !!t.prazo && t.prazo.slice(0, 10) < hoje)
    const semana = abertas.filter((t) => {
      const p = (t.prazo || '').slice(0, 10)
      return p && p >= hoje && p <= fimISO
    })
    const semPrazo = abertas.filter((t) => !t.prazo)
    return { abertas, atrasadas, semana, semPrazo }
  }, [tarefas])

  const cartoes = [
    {
      id: 'atrasadas',
      titulo: 'Tarefas atrasadas',
      valor: resumo.atrasadas ? resumo.atrasadas.length : null,
      detalhe: 'Prazo vencido e ainda em aberto',
      icon: AlertTriangle,
      cor: '#b91c1c',
      fundo: '#fef2f2',
      rota: '/tarefas',
    },
    {
      id: 'semana',
      titulo: 'Vencem em 7 dias',
      valor: resumo.semana ? resumo.semana.length : null,
      detalhe: 'Ação necessária nesta semana',
      icon: CalendarClock,
      cor: '#b45309',
      fundo: '#fffbeb',
      rota: '/tarefas',
    },
    {
      id: 'abertas',
      titulo: 'Tarefas em aberto',
      valor: resumo.abertas ? resumo.abertas.length : null,
      detalhe: 'Total na esteira (todas as áreas)',
      icon: ClipboardList,
      cor: '#1d4ed8',
      fundo: '#eff6ff',
      rota: '/tarefas',
    },
    {
      id: 'semprazo',
      titulo: 'Sem prazo definido',
      valor: resumo.semPrazo ? resumo.semPrazo.length : null,
      detalhe: 'Aberto sem data — risco de esquecimento',
      icon: FileText,
      cor: '#6d28d9',
      fundo: '#f5f3ff',
      rota: '/tarefas',
    },
  ]

  const volumes = [
    { label: 'Reuniões & Atas', valor: atas, rota: '/atas', icon: Users },
    { label: 'Projetos', valor: projetos, rota: '/projetos', icon: FolderKanban },
    { label: 'Documentos', valor: documentos, rota: '/documentos', icon: FileText },
    { label: 'Parceiros & Contatos', valor: parceiros, rota: '/parceiros', icon: Users },
  ]

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <LayoutGrid className="h-5 w-5" style={{ color: '#14532d' }} />
            Central de Controle
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            O que exige ação agora — operação consolidada, não indicadores.
          </p>
        </div>
        {carregando && <Loader2 className="h-5 w-5 animate-spin text-gray-400 mt-1" />}
      </div>

      {/* Cartões de ação */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cartoes.map((c) => {
          const Icon = c.icon
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => navigate(c.rota)}
              className="group text-left bg-white rounded-xl border p-4 transition-all hover:shadow-md"
              style={{ borderColor: '#e5e7eb' }}
            >
              <div className="flex items-start justify-between">
                <span
                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg"
                  style={{ background: c.fundo, color: c.cor }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{ color: '#9ca3af' }}
                />
              </div>
              <div className="mt-2.5 text-[22px] font-bold leading-none tabular-nums text-gray-900">
                {n(c.valor)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-gray-700">{c.titulo}</div>
              <div className="text-[10px] text-gray-500 leading-tight mt-0.5">{c.detalhe}</div>
            </button>
          )
        })}
      </div>

      {/* Lista de atrasadas — o que o dono precisa ver primeiro */}
      <div className="bg-white rounded-xl border" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" style={{ color: '#b91c1c' }} />
            <h2 className="text-sm font-bold text-gray-900">Atrasadas — prioridade de hoje</h2>
          </div>
          <span
            className="text-xs font-bold px-2 py-0.5 rounded-full tabular-nums"
            style={{ background: '#fef2f2', color: '#b91c1c' }}
          >
            {n(resumo.atrasadas ? resumo.atrasadas.length : null)}
          </span>
        </div>
        <div className="divide-y divide-gray-100">
          {(resumo.atrasadas || []).slice(0, 8).map((t) => {
            const atraso = Math.floor(
              (new Date(hojeISO()).getTime() -
                new Date((t.prazo || '').slice(0, 10) + 'T00:00:00').getTime()) /
                86400000,
            )
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate('/tarefas?tarefa=' + t.id)}
                className="w-full text-left px-4 py-2 hover:bg-gray-50 transition-colors flex items-center gap-3"
              >
                <span
                  className="text-[11px] font-bold tabular-nums shrink-0"
                  style={{ color: '#b91c1c' }}
                >
                  {atraso > 0 ? `${atraso}d` : 'hoje'}
                </span>
                <span className="text-[12px] text-gray-800 truncate flex-1">
                  {t.titulo || '(sem título)'}
                </span>
                {t.empresa && (
                  <span className="text-[10px] text-gray-500 shrink-0">{t.empresa}</span>
                )}
              </button>
            )
          })}
          {resumo.atrasadas && resumo.atrasadas.length === 0 && (
            <p className="text-center text-[12px] text-gray-400 py-8">
              Nenhuma tarefa atrasada. Esteira em dia.
            </p>
          )}
          {!resumo.atrasadas && (
            <p className="text-center text-[12px] text-gray-400 py-8">
              Não foi possível ler as tarefas agora — tente atualizar a página.
            </p>
          )}
        </div>
      </div>

      {/* Volumes por área — atalho direto */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {volumes.map((v) => {
          const Icon = v.icon
          return (
            <button
              key={v.label}
              type="button"
              onClick={() => navigate(v.rota)}
              className={cn(
                'flex items-center gap-2.5 bg-white rounded-xl border px-3 py-2.5 text-left',
                'hover:shadow-sm transition-all',
              )}
              style={{ borderColor: '#e5e7eb' }}
            >
              <Icon className="h-4 w-4 shrink-0" style={{ color: '#14532d' }} />
              <div className="min-w-0">
                <div className="text-[15px] font-bold tabular-nums text-gray-900 leading-none">
                  {n(v.valor)}
                </div>
                <div className="text-[10px] text-gray-500 truncate">{v.label}</div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
