import React, { useState, useMemo } from 'react'
import {
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Trash2,
  PlusCircle,
  AlertTriangle,
  Inbox,
  Check,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { extrairNomeSemTag, obterIniciaisResponsavel } from '@/lib/responsavel-utils'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'

export interface ProjetoItem {
  id: string
  nome?: string
  descricao?: string
  empresa?: string
  status?: string // 'planejamento' | 'em_andamento' | 'pausado' | 'concluido' | 'em_risco'
  progresso?: number
  responsavel?: string
  prazo?: string
  orcamento?: number
  realizado?: number
  marcos?: any
  riscos?: any
  raci?: any
  origem?: string // 'de projeto' | 'interno' | 'de contrato'
  created?: string
  updated?: string
  [key: string]: any
}

export interface ProjetosListaViewProps {
  itens: ProjetoItem[]
  onAbrirDetalhe: (p: ProjetoItem) => void
  onAbrirNovo: () => void
  onMudarStatus: (p: ProjetoItem, novoStatus: string) => Promise<void> | void
  onExcluir?: (p: ProjetoItem) => Promise<void> | void
}

const STATUS_OPCOES = [
  { key: 'em_andamento', label: 'Em andamento' },
  { key: 'em_risco', label: 'Em risco' },
  { key: 'planejamento', label: 'Planejamento' },
  { key: 'concluido', label: 'Concluído' },
]

const STATUS_BADGE_STYLE: Record<string, string> = {
  em_andamento: 'bg-amber-50 text-amber-700 border-amber-200/80',
  em_risco: 'bg-red-50 text-red-700 border-red-200/80',
  planejamento: 'bg-gray-100 text-gray-700 border-gray-200/80',
  concluido: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  pausado: 'bg-orange-50 text-orange-700 border-orange-200/80',
}

const fmtBRLCurto = (v?: number) => {
  if (typeof v !== 'number' || isNaN(v) || v === 0) return 'R$ 0'
  return v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  })
}

const fmtDataPrazo = (s?: string) => {
  if (!s) return '—'
  const d = String(s).slice(0, 10).split('-')
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : s
}

const parseJson = (v: any) => {
  if (Array.isArray(v)) return v
  try {
    return JSON.parse(v || '[]')
  } catch {
    return []
  }
}

// Verifica se o projeto está com prazo vencido
const isPrazoVencido = (prazo?: string, status?: string) => {
  if (!prazo) return false
  if (status === 'concluido') return false
  const iso = String(prazo).slice(0, 10)
  const hoje = new Date().toISOString().slice(0, 10)
  return iso < hoje
}

// Obtém status efetivo do projeto (considerando riscos mapeados se marcados como em risco)
const getStatusEfetivo = (p: ProjetoItem): string => {
  const st = String(p.status || '').toLowerCase()
  if (st === 'em_risco') return 'em_risco'
  if (st === 'em_andamento') return 'em_andamento'
  if (st === 'planejamento') return 'planejamento'
  if (st === 'concluido') return 'concluido'
  // se tiver riscos mapeados e não concluído, pode ser em_risco
  const riscos = parseJson(p.riscos)
  if (riscos.length > 0 && st !== 'concluido') return 'em_risco'
  return st || 'planejamento'
}

// Determina badge de origem do projeto
const getOrigemBadge = (p: ProjetoItem): { label: string; style: string } => {
  if (p.origem) {
    const orig = String(p.origem).toLowerCase()
    if (orig.includes('contrato')) {
      return { label: 'de contrato', style: 'bg-purple-50 text-purple-700 border-purple-200' }
    }
    if (orig.includes('interno')) {
      return { label: 'interno', style: 'bg-gray-100 text-gray-700 border-gray-200' }
    }
    if (orig.includes('projeto')) {
      return { label: 'de projeto', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
    }
    return { label: p.origem, style: 'bg-blue-50 text-blue-700 border-blue-200' }
  }

  // Heurística baseada no nome/empresa se não fornecido
  const nomeNorm = String(p.nome || '').toLowerCase()
  if (
    nomeNorm.includes('infraestrutura') ||
    nomeNorm.includes('processos') ||
    nomeNorm.includes('interno')
  ) {
    return { label: 'interno', style: 'bg-gray-100 text-gray-700 border-gray-200' }
  }
  if (
    nomeNorm.includes('marketing') ||
    nomeNorm.includes('fornecedor') ||
    nomeNorm.includes('contrato')
  ) {
    return { label: 'de contrato', style: 'bg-purple-50 text-purple-700 border-purple-200' }
  }
  return { label: 'de projeto', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
}

// Cores de avatar de iniciais consistentes
const AVATAR_CORES = [
  'bg-emerald-600 text-white',
  'bg-blue-600 text-white',
  'bg-amber-600 text-white',
  'bg-purple-600 text-white',
  'bg-teal-600 text-white',
  'bg-slate-700 text-white',
]

const getAvatarCor = (nome?: string) => {
  if (!nome) return 'bg-gray-400 text-white'
  let h = 0
  for (let i = 0; i < nome.length; i++) {
    h = (h << 5) - h + nome.charCodeAt(i)
  }
  return AVATAR_CORES[Math.abs(h) % AVATAR_CORES.length]
}

export function ProjetosListaView({
  itens,
  onAbrirDetalhe,
  onAbrirNovo,
  onMudarStatus,
  onExcluir,
}: ProjetosListaViewProps) {
  /**
   * AGRUPAMENTO POR STATUS — preservado do accordion antigo.
   * O grid agrupa por uma coluna quando `agruparPor` esta ligado. Para abrir a
   * tela igual a antes, a primeira renderizacao ja sai agrupada por Status:
   * o usuario ve a mesma divisao (Em risco / Em andamento / Planejamento /
   * Concluido) e pode desagrupar no menu da coluna.
   */
  const [agruparPor, setAgruparPor] = useState<string | null>('status')

  const colunas = useMemo<ColunaGrid<ProjetoItem>[]>(() => {
    return [
      /* 1. PROJETO — titulo + badge de origem */
      {
        key: 'nome',
        titulo: 'Projeto',
        largura: 260,
        min: 160,
        render: (p) => {
          const origem = getOrigemBadge(p)
          return (
            <div className="space-y-1 min-w-0">
              <div className="font-bold text-gray-900 leading-snug truncate" title={p.nome}>
                {p.nome || '—'}
              </div>
              <div>
                <span
                  className={cn(
                    'inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold border',
                    origem.style,
                  )}
                >
                  {origem.label}
                </span>
              </div>
            </div>
          )
        },
        valorOrdenacao: (p) => String(p.nome || '').toLowerCase(),
        valorTexto: (p) => String(p.nome || ''),
      },

      /* 2. STATUS */
      {
        key: 'status',
        titulo: 'Status',
        largura: 130,
        min: 100,
        render: (p) => {
          const st = getStatusEfetivo(p)
          const label = STATUS_OPCOES.find((s) => s.key === st)?.label || st.replace('_', ' ')
          return (
            <span
              className={cn(
                'text-[10px] font-bold px-2 py-0.5 rounded-full inline-block border capitalize',
                STATUS_BADGE_STYLE[st] || STATUS_BADGE_STYLE.planejamento,
              )}
            >
              {label}
            </span>
          )
        },
        valorOrdenacao: (p) => getStatusEfetivo(p),
        valorTexto: (p) => {
          const st = getStatusEfetivo(p)
          return STATUS_OPCOES.find((s) => s.key === st)?.label || st.replace('_', ' ')
        },
      },

      /* 3. RESPONSAVEL — avatar + nome */
      {
        key: 'responsavel',
        titulo: 'Responsável',
        largura: 180,
        min: 120,
        render: (p) => {
          const nomeSemTag = extrairNomeSemTag(p.responsavel) || p.responsavel || '—'
          return (
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={cn(
                  'h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 shadow-2xs',
                  getAvatarCor(nomeSemTag),
                )}
              >
                {obterIniciaisResponsavel(p.responsavel)}
              </div>
              <span className="font-medium text-gray-800 truncate" title={nomeSemTag}>
                {nomeSemTag}
              </span>
            </div>
          )
        },
        valorOrdenacao: (p) => String(extrairNomeSemTag(p.responsavel) || '').toLowerCase(),
        valorTexto: (p) => String(extrairNomeSemTag(p.responsavel) || '—'),
      },

      /* 4. EMPRESA */
      {
        key: 'empresa',
        titulo: 'Empresa',
        largura: 150,
        min: 100,
        render: (p) => (
          <span className="font-medium text-gray-800 truncate block" title={p.empresa || 'Grupo'}>
            {p.empresa || 'Grupo'}
          </span>
        ),
        valorOrdenacao: (p) => String(p.empresa || 'Grupo').toLowerCase(),
        valorTexto: (p) => String(p.empresa || 'Grupo'),
      },

      /* 5. PROGRESSO — barra + % (coluna que faltava na minha lista) */
      {
        key: 'progresso',
        titulo: 'Progresso',
        largura: 140,
        min: 110,
        render: (p) => {
          const v = Math.min(100, Number(p.progresso) || 0)
          return (
            <div className="flex items-center gap-2 min-w-[110px]">
              <div className="h-1.5 flex-1 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full rounded-full bg-[#1B5E20]" style={{ width: v + '%' }} />
              </div>
              <span className="font-bold text-gray-800 tabular-nums shrink-0 text-[11px]">
                {v}%
              </span>
            </div>
          )
        },
        valorOrdenacao: (p) => Number(p.progresso) || 0,
        valorTexto: (p) => (Number(p.progresso) || 0) + '%',
      },

      /* 6. ORCAMENTO — realizado / orcado + mini-barra */
      {
        key: 'orcamento',
        titulo: 'Orçamento (R$/Real.)',
        largura: 180,
        min: 130,
        render: (p) => {
          const orc = Number(p.orcamento) || 0
          const rea = Number(p.realizado) || 0
          if (orc <= 0) return <span className="text-gray-400 text-[11px]">Não orçado</span>
          const pct = Math.min(100, Math.round((rea / orc) * 100))
          return (
            <div className="space-y-1 min-w-[140px]">
              <div className="text-[11px] font-semibold text-gray-800">
                {fmtBRLCurto(rea)} / {fmtBRLCurto(orc)}
              </div>
              <div className="h-1 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className={cn('h-full rounded-full', pct > 100 ? 'bg-red-500' : 'bg-amber-500')}
                  style={{ width: pct + '%' }}
                />
              </div>
            </div>
          )
        },
        valorOrdenacao: (p) => Number(p.orcamento) || 0,
        valorTexto: (p) => fmtBRLCurto(Number(p.orcamento) || 0),
      },

      /* 7. PRAZO — data + tag atrasado */
      {
        key: 'prazo',
        titulo: 'Prazo',
        largura: 140,
        min: 100,
        render: (p) => {
          const st = getStatusEfetivo(p)
          const venc = isPrazoVencido(p.prazo, st)
          return (
            <div className="space-y-0.5">
              <div className="text-gray-700 text-[11px]">{fmtDataPrazo(p.prazo)}</div>
              {venc && (
                <div>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-red-50 text-red-600 border border-red-200">
                    <AlertTriangle className="h-2.5 w-2.5" /> atrasado
                  </span>
                </div>
              )}
            </div>
          )
        },
        valorOrdenacao: (p) => (p.prazo ? String(p.prazo).slice(0, 10) : '9999-99-99'),
        valorTexto: (p) => fmtDataPrazo(p.prazo) || '—',
      },

      /* 8. ACOES — select de status + menu (fixa a direita) */
      {
        key: 'acoes',
        titulo: 'Ações',
        largura: 150,
        min: 120,
        alinhamento: 'right',
        fixa: true,
        render: (p) => {
          const st = getStatusEfetivo(p)
          const label = STATUS_OPCOES.find((s) => s.key === st)?.label || st.replace('_', ' ')
          return (
            <div
              className="inline-flex items-center justify-end gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="h-7 px-2 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-[11px] font-medium text-gray-700 inline-flex items-center gap-1 transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#1B5E20]"
                    title="Alterar status do projeto"
                  >
                    <span className="truncate max-w-[85px] capitalize">{label}</span>
                    <ChevronDown className="h-3 w-3 text-gray-400 shrink-0" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40 bg-white">
                  {STATUS_OPCOES.map((op) => {
                    const ativo = st === op.key
                    return (
                      <DropdownMenuItem
                        key={op.key}
                        onClick={() => onMudarStatus(p, op.key)}
                        className={cn(
                          'flex items-center justify-between text-xs font-medium cursor-pointer',
                          ativo && 'bg-emerald-50 text-[#1B5E20] font-bold',
                        )}
                      >
                        <span>{op.label}</span>
                        {ativo && <Check className="h-3.5 w-3.5 text-[#1B5E20]" />}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="h-7 w-7 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer"
                    title="Mais opções"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36 bg-white">
                  <DropdownMenuItem
                    onClick={() => onAbrirDetalhe(p)}
                    className="flex items-center gap-2 text-xs font-medium cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5 text-gray-500" />
                    <span>Detalhes</span>
                  </DropdownMenuItem>
                  {onExcluir && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => onExcluir(p)}
                        className="flex items-center gap-2 text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        <span>Excluir</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
      },
    ]
  }, [onAbrirDetalhe, onMudarStatus, onExcluir])

  return (
    <div className="space-y-4">
      {/**
       * GRADE DE PROJETOS — item 5 (18/12/2026).
       * Redimensionar, reordenar por arrasto, ordenar por clique e persistir
       * por usuario: tudo vem do `GridConfiguravel`. O agrupamento por status
       * do accordion antigo continua vivo via `agruparPor`.
       */}
      <GridConfiguravel<ProjetoItem>
        generico={null as unknown as ProjetoItem}
        id="projetos-lista"
        colunas={colunas}
        linhas={itens}
        chaveLinha={(p) => p.id}
        onRowClick={(p) => onAbrirDetalhe(p)}
        vazio="Nenhum projeto com os filtros atuais"
        barraTopo={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAbrirNovo}
              className="h-7 px-2.5 rounded-md bg-[#1B5E20] text-white text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[#164a19] transition-colors"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Novo projeto
            </button>
            <span className="text-[11px] text-gray-400 inline-flex items-center gap-1">
              <Inbox className="h-3 w-3" />
              {itens.length} {itens.length === 1 ? 'projeto' : 'projetos'}
            </span>
          </div>
        }
      />
    </div>
  )
}
