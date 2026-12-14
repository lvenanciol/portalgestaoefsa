import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import { CotacaoFormDialog } from '@/components/cotacoes/CotacaoFormDialog'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { useApp } from '@/context/AppContext'
import { useFiltroPersistente } from '@/hooks/use-filtro-persistente'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Plus,
  Search,
  LayoutList,
  Columns3,
  Download,
  Link2,
  CalendarDays,
  Users,
  RefreshCw,
} from 'lucide-react'
import { ROTULO_STATUS, corStatus, type StatusCotacao } from '@/services/cotacoes-service'

// ============================================================================
// COTAÇÕES — lista e quadro (mesma tela, duas visões)
// ============================================================================
//
// UMA tela, DUAS VISÕES (lista e quadro). Mesma consulta, mesmos filtros,
// mesma permissão — o Kanban e o CRUD de Tarefas divergiram por serem telas
// separadas; aqui não se repete.
//
// ITEM (d) DO DONO (11/12/2026): botão de ATUALIZAR ao lado do filtro de
// empresas. Ele recarrega a lista e as contagens sem sair da tela e sem
// perder busca/filtros — é o "atualizar" que faltava quando alguém convidava
// fornecedor ou registrava proposta em outra aba.
// ============================================================================

const COLUNAS_QUADRO: StatusCotacao[] = [
  'rascunho',
  'aberta',
  'em_analise',
  'aguardando_aprovacao',
  'aprovada',
  'concluida',
]

export default function CotacoesPage() {
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')
  const navigate = useNavigate()
  const { empresas } = useApp()

  const [carregando, setCarregando] = useState(true)
  const [cotacoes, setCotacoes] = useState<any[]>([])
  const [contagemForn, setContagemForn] = useState<Record<string, number>>({})
  const [visao, setVisao] = useState<'lista' | 'quadro'>(() => {
    try {
      return localStorage.getItem('cotacoes_visao') === 'quadro' ? 'quadro' : 'lista'
    } catch (_) {
      return 'lista'
    }
  })
  /** ITEM 3 (14/12/2026): filtros de cotações persistidos por usuário. */
  const usuarioCot = (() => {
    try {
      return String((window as any).__pgeUserEmail || '')
    } catch (_) {
      return ''
    }
  })()
  const [busca, setBusca] = useFiltroPersistente<string>('cotacoes.lista', 'busca', '', usuarioCot)
  const [filtroStatus, setFiltroStatus] = useFiltroPersistente<string>(
    'cotacoes.lista',
    'status',
    'todos',
    usuarioCot,
  )
  const [filtroEmpresa, setFiltroEmpresa] = useFiltroPersistente<string>(
    'cotacoes.lista',
    'empresa',
    'todas',
    usuarioCot,
  )
  const [atualizando, setAtualizando] = useState(false)
  const [formAberto, setFormAberto] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = await pb.collection('cotacoes').getFullList({
        sort: '-created',
        expand: 'projeto_id,tarefa_id,ata_id,solicitante_id,aprovador_id',
      })
      setCotacoes(lista)
      try {
        const convites = await pb.collection('cotacoes_fornecedores').getFullList({
          fields: 'cotacao_id',
        })
        const mapa: Record<string, number> = {}
        for (const c of convites as any[]) {
          const k = String(c.cotacao_id || '')
          if (k) mapa[k] = (mapa[k] || 0) + 1
        }
        setContagemForn(mapa)
      } catch (_c) {
        /* contagem é informativa: não impede a lista */
      }
    } catch (e: any) {
      toast({
        title: 'Não foi possível carregar as cotações',
        description: String(e?.message || e).slice(0, 200),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    try {
      localStorage.setItem('cotacoes_visao', visao)
    } catch (_v) {
      /* navegador sem localStorage: vale só nesta sessão */
    }
  }, [visao])

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return cotacoes.filter((c) => {
      if (filtroStatus !== 'todos' && String(c.status || '') !== filtroStatus) return false
      if (filtroEmpresa !== 'todas' && String(c.empresa || '') !== filtroEmpresa) return false
      if (!t) return true
      const alvo = [c.numero, c.titulo, c.empresa, c.centro_resultado]
        .map((x) => String(x || '').toLowerCase())
        .join(' ')
      return alvo.indexOf(t) >= 0
    })
  }, [cotacoes, busca, filtroStatus, filtroEmpresa])

  const kpis = useMemo(() => {
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    let abertas = 0
    let aguardando = 0
    let aprovadasMes = 0
    let valorAberto = 0
    const mesAtual = hoje.getMonth()
    const anoAtual = hoje.getFullYear()
    for (const c of cotacoes) {
      const s = String(c.status || '')
      if (s === 'rascunho' || s === 'aberta' || s === 'em_analise') {
        abertas++
        valorAberto += Number(c.valor_estimado) || 0
      }
      if (s === 'aguardando_aprovacao') aguardando++
      if (s === 'aprovada' || s === 'concluida') {
        const d = c.created ? new Date(c.created) : null
        if (d && d.getMonth() === mesAtual && d.getFullYear() === anoAtual) aprovadasMes++
      }
    }
    return { abertas, aguardando, aprovadasMes, valorAberto }
  }, [cotacoes])

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    try {
      const s = String(v).slice(0, 10)
      const [a, m, d] = s.split('-')
      if (!a || !m || !d) return '—'
      return d + '/' + m + '/' + a
    } catch (_) {
      return '—'
    }
  }

  const vinculoDe = (c: any) => {
    if (c.projeto_id) return { tipo: 'Projeto', nome: c.expand?.projeto_id?.nome || 'Projeto' }
    if (c.tarefa_id) return { tipo: 'Tarefa', nome: c.expand?.tarefa_id?.titulo || 'Tarefa' }
    if (c.ata_id) return { tipo: 'Ata', nome: c.expand?.ata_id?.titulo || 'Ata' }
    return null
  }

  const exportarCsv = () => {
    const cab = ['Numero', 'Titulo', 'Empresa', 'Status', 'Prazo', 'ValorEstimado', 'Vinculo']
    const linhas = filtradas.map((c) => {
      const v = vinculoDe(c)
      return [
        c.numero,
        c.titulo,
        c.empresa,
        ROTULO_STATUS[String(c.status)] || c.status,
        fmtData(c.prazo_resposta),
        Number(c.valor_estimado) || 0,
        v ? v.tipo : '',
      ]
    })
    const csv = [cab, ...linhas]
      .map((l) => l.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(';'))
      .join('\n')
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'cotacoes.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4 pb-8">
      {/* ---------------- CABEÇALHO ---------------- */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
        <div>
          <h1 className="text-2xl lg:text-[26px] font-bold text-foreground tracking-tight">
            Cotações
          </h1>
          <p className="text-xs sm:text-[13px] text-muted-foreground mt-0.5">
            Solicitações de compra, propostas de fornecedores e aprovações
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9" onClick={exportarCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar CSV
          </Button>
          {podeAcao('novo') && (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={() => setFormAberto(true)}
            >
              <Plus className="h-4 w-4 mr-1.5" /> Nova cotação
            </Button>
          )}
        </div>
      </div>

      {/* ---------------- KPIs ---------------- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { rotulo: 'Em aberto', valor: String(kpis.abertas) },
          { rotulo: 'Aguardando aprovação', valor: String(kpis.aguardando) },
          { rotulo: 'Aprovadas no mês', valor: String(kpis.aprovadasMes) },
          { rotulo: 'Valor em aberto', valor: fmt(kpis.valorAberto) },
        ].map((k) => (
          <div key={k.rotulo} className="rounded-xl border border-border bg-card p-3">
            <div className="text-[10.5px] uppercase tracking-wide text-muted-foreground font-semibold">
              {k.rotulo}
            </div>
            <div className="text-lg font-bold text-foreground mt-0.5">{k.valor}</div>
          </div>
        ))}
      </div>

      {/* ---------------- BARRA DE FILTROS ---------------- */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-[380px]">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por número, título ou empresa..."
            className="h-9 pl-8 text-xs"
          />
        </div>
        <select
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value)}
          className="h-9 rounded-md border border-border bg-background px-2 text-xs"
        >
          <option value="todos">Status: todos</option>
          <option value="rascunho">Rascunho</option>
          <option value="aberta">Aberta</option>
          <option value="em_analise">Em análise</option>
          <option value="aguardando_aprovacao">Aguardando aprovação</option>
          <option value="aprovada">Aprovada</option>
          <option value="reprovada">Reprovada</option>
          <option value="concluida">Concluída</option>
          <option value="cancelada">Cancelada</option>
        </select>
        <Select value={filtroEmpresa} onValueChange={(v) => setFiltroEmpresa(v)}>
          <SelectTrigger
            className="h-9 min-w-[170px] max-w-[220px] bg-white border-border text-xs font-medium"
            aria-label="Filtro de empresa"
          >
            <div className="flex items-center gap-1.5 truncate">
              {filtroEmpresa !== 'todas' ? (
                <EmpresaIcon nome={filtroEmpresa} className="h-3.5 w-3.5" />
              ) : (
                <Users className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              )}
              <span className="truncate">
                {filtroEmpresa === 'todas' ? 'Todas empresas' : filtroEmpresa}
              </span>
            </div>
          </SelectTrigger>
          <SelectContent align="start" className="w-[220px] bg-white">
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

        {/* item d — atualizar ao lado do filtro de empresas */}
        <button
          type="button"
          onClick={async () => {
            if (atualizando) return
            setAtualizando(true)
            try {
              await carregar()
            } finally {
              setAtualizando(false)
            }
          }}
          disabled={atualizando}
          title="Atualizar a lista"
          aria-label="Atualizar a lista"
          className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-[#1B5E20] hover:bg-muted/50 disabled:opacity-60"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (atualizando ? 'animate-spin' : '')} />
        </button>

        <div className="ml-auto inline-flex rounded-md border border-border overflow-hidden">
          <button
            type="button"
            onClick={() => setVisao('lista')}
            className={
              'h-9 px-2.5 text-xs inline-flex items-center gap-1 ' +
              (visao === 'lista'
                ? 'bg-[#1B5E20] text-white font-semibold'
                : 'bg-background text-muted-foreground')
            }
          >
            <LayoutList className="h-3.5 w-3.5" /> Lista
          </button>
          <button
            type="button"
            onClick={() => setVisao('quadro')}
            className={
              'h-9 px-2.5 text-xs inline-flex items-center gap-1 border-l border-border ' +
              (visao === 'quadro'
                ? 'bg-[#1B5E20] text-white font-semibold'
                : 'bg-background text-muted-foreground')
            }
          >
            <Columns3 className="h-3.5 w-3.5" /> Quadro
          </button>
        </div>
      </div>

      {/* ---------------- CONTEÚDO ---------------- */}
      {carregando ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center text-sm text-muted-foreground">
          Carregando cotações...
        </div>
      ) : filtradas.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center">
          <p className="text-[13px] text-muted-foreground">Nenhuma cotação encontrada.</p>
          {podeAcao('novo') && (
            <Button
              size="sm"
              className="mt-3 bg-[#1B5E20] hover:bg-[#164a19] text-white"
              onClick={() => setFormAberto(true)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Criar a primeira
            </Button>
          )}
        </div>
      ) : visao === 'lista' ? (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-muted text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            <div className="col-span-2">Número</div>
            <div className="col-span-4">Título</div>
            <div className="col-span-2">Empresa</div>
            <div className="col-span-1 text-center">Forn.</div>
            <div className="col-span-2">Prazo</div>
            <div className="col-span-1 text-right">Valor</div>
          </div>
          {filtradas.map((c) => {
            const v = vinculoDe(c)
            return (
              <div
                key={c.id}
                onClick={() => navigate('/cotacoes/' + c.id)}
                className="grid grid-cols-12 gap-2 px-3 py-2 border-t border-border items-center hover:bg-muted/40 cursor-pointer"
              >
                <div className="col-span-2 font-mono text-[11px] text-muted-foreground">
                  {c.numero || '—'}
                </div>
                <div className="col-span-4 min-w-0">
                  <div className="text-[12.5px] font-semibold text-foreground truncate">
                    {c.titulo}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                    <span
                      className={
                        'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ' +
                        corStatus(String(c.status || ''))
                      }
                    >
                      {ROTULO_STATUS[String(c.status)] || c.status || '—'}
                    </span>
                    {v && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1 py-0.5 text-[9.5px] text-muted-foreground"
                        title={v.nome}
                      >
                        <Link2 className="h-2.5 w-2.5" /> {v.tipo}
                      </span>
                    )}
                  </div>
                </div>
                <div className="col-span-2 text-[11.5px] text-muted-foreground truncate">
                  {c.empresa || '—'}
                </div>
                <div className="col-span-1 text-center text-[11.5px] text-muted-foreground">
                  {contagemForn[c.id] || 0}
                </div>
                <div className="col-span-2 text-[11.5px] text-muted-foreground inline-flex items-center gap-1">
                  <CalendarDays className="h-3 w-3" /> {fmtData(c.prazo_resposta)}
                </div>
                <div className="col-span-1 text-right text-[12px] font-semibold text-foreground tabular-nums">
                  {c.valor_estimado ? fmt(c.valor_estimado) : '—'}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-2">
          {COLUNAS_QUADRO.map((col) => {
            const doCol = filtradas.filter((c) => String(c.status || 'rascunho') === col)
            return (
              <div
                key={col}
                className="rounded-xl border border-border bg-muted/30 p-2 min-h-[140px]"
              >
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-foreground">
                    {ROTULO_STATUS[col]}
                  </span>
                  <span className="text-[10px] text-muted-foreground bg-background rounded-full px-1.5 border border-border">
                    {doCol.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {doCol.map((c) => {
                    const v = vinculoDe(c)
                    return (
                      <div
                        key={c.id}
                        onClick={() => navigate('/cotacoes/' + c.id)}
                        className="rounded-lg border border-border bg-card p-2 shadow-xs cursor-pointer hover:border-[#1B5E20]/40"
                      >
                        <div className="font-mono text-[9.5px] text-muted-foreground">
                          {c.numero}
                        </div>
                        <div className="text-[11.5px] font-semibold text-foreground leading-snug mt-0.5 line-clamp-2">
                          {c.titulo}
                        </div>
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="text-[11px] font-bold text-foreground tabular-nums">
                            {c.valor_estimado ? fmt(c.valor_estimado) : '—'}
                          </span>
                          {v && <Link2 className="h-3 w-3 text-muted-foreground" />}
                        </div>
                        <div className="flex items-center justify-between mt-1 text-[9.5px] text-muted-foreground">
                          <span className="inline-flex items-center gap-0.5">
                            <Users className="h-2.5 w-2.5" /> {contagemForn[c.id] || 0}
                          </span>
                          <span>{fmtData(c.prazo_resposta)}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <CotacaoFormDialog
        open={formAberto}
        onOpenChange={setFormAberto}
        onCriada={() => {
          toast({ title: 'Cotação criada' })
          carregar()
        }}
      />
    </div>
  )
}
