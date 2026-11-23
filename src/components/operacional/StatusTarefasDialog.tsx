import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { Loader2, Plus, Trash2, Pencil, GripVertical, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'

// ============================================================================
// CRUD DOS STATUS DA TAREFA (23/11/2026) — ITEM 2d DO DONO
//
// DIRETIVA: "Um usuário do grupo 'admin' deve ter permissão para CRUD dos
// status pré-definidos, ou seja, alterar nome de status, apagar status,
// criar novos status, etc…"
//
// A coleção `tarefas_status` já existe (migração 0143) com 5 status semeados
// e escrita restrita ao grupo Admin. O que faltava era a TELA — este
// componente fecha isso.
//
// REGRAS APLICADAS
// ----------------
//  · `chave` não muda depois de criada: é o valor gravado em
//    `tarefas.status_kanban`. Renomear altera só o rótulo exibido.
//  · Não permitir apagar o status que ainda tem tarefas: avisa quantas e
//    oferece desativar em vez de apagar (nada de órfão no kanban).
//  · `ordem` define a sequência do fluxo; sobe/desce por botão.
//  · `finaliza` marca o status que encerra a tarefa (usado nos contadores).
// ============================================================================

interface StatusItem {
  id: string
  chave: string
  rotulo: string
  rotulo_curto?: string
  cor?: string
  ordem?: number
  ativo?: boolean
  finaliza?: boolean
}

interface Props {
  aberto: boolean
  aoFechar: () => void
  aoMudar?: () => void
}

const CORES = ['#6B7280', '#1B5E20', '#1D4ED8', '#B45309', '#B91C1C', '#7C3AED', '#0891B2']

export function StatusTarefasDialog({ aberto, aoFechar, aoMudar }: Props) {
  const [itens, setItens] = useState<StatusItem[]>([])
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [novo, setNovo] = useState({ rotulo: '', rotulo_curto: '', cor: '#6B7280' })

  const carregar = async () => {
    setCarregando(true)
    setErro('')
    try {
      const rs = await pb.collection('tarefas_status').getFullList({ sort: 'ordem' })
      setItens(
        rs.map((r: any) => ({
          id: String(r.id),
          chave: String(r.chave || ''),
          rotulo: String(r.rotulo || ''),
          rotulo_curto: String(r.rotulo_curto || ''),
          cor: String(r.cor || '#6B7280'),
          ordem: Number(r.ordem || 0),
          ativo: r.ativo !== false,
          finaliza: !!r.finaliza,
        })),
      )
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os status.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (aberto) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto])

  const chaveDe = (rotulo: string) =>
    rotulo
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'status'

  const criar = async () => {
    const rotulo = novo.rotulo.trim()
    if (!rotulo) {
      setErro('Informe o nome do status.')
      return
    }
    const chave = chaveDe(rotulo)
    if (itens.some((i) => i.chave === chave)) {
      setErro('Já existe um status com essa chave: ' + chave)
      return
    }
    setSalvando(true)
    setErro('')
    try {
      const proxima = itens.reduce((a, i) => Math.max(a, Number(i.ordem) || 0), 0) + 1
      await pb.collection('tarefas_status').create({
        chave,
        rotulo,
        rotulo_curto: novo.rotulo_curto.trim() || rotulo,
        cor: novo.cor,
        ordem: proxima,
        ativo: true,
        finaliza: false,
      })
      setNovo({ rotulo: '', rotulo_curto: '', cor: '#6B7280' })
      await carregar()
      aoMudar?.()
      toast({ title: 'Status criado', description: rotulo })
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível criar.')
    } finally {
      setSalvando(false)
    }
  }

  const atualizar = async (id: string, dados: Record<string, any>) => {
    setSalvando(true)
    setErro('')
    try {
      await pb.collection('tarefas_status').update(id, dados)
      await carregar()
      aoMudar?.()
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  const apagar = async (item: StatusItem) => {
    // conta as tarefas nesse status antes de deixar apagar
    let usadas = 0
    try {
      const r = await pb.collection('tarefas').getList(1, 1, {
        filter: `status_kanban = "${item.chave}"`,
      })
      usadas = r.totalItems
    } catch (_e) {
      usadas = 0
    }
    if (usadas > 0) {
      setErro(
        `"${item.rotulo}" está em ${usadas} tarefa(s). Desative em vez de apagar ` +
          'para não deixar tarefa sem coluna no kanban.',
      )
      return
    }
    setSalvando(true)
    try {
      await pb.collection('tarefas_status').delete(item.id)
      await carregar()
      aoMudar?.()
      toast({ title: 'Status apagado', description: item.rotulo })
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível apagar.')
    } finally {
      setSalvando(false)
    }
  }

  const mover = async (item: StatusItem, delta: number) => {
    const ordenados = [...itens].sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
    const i = ordenados.findIndex((x) => x.id === item.id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= ordenados.length) return
    const a = ordenados[i]
    const b = ordenados[j]
    setSalvando(true)
    try {
      await pb.collection('tarefas_status').update(a.id, { ordem: b.ordem ?? j })
      await pb.collection('tarefas_status').update(b.id, { ordem: a.ordem ?? i })
      await carregar()
      aoMudar?.()
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível reordenar.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto pr-12">
        <DialogHeader>
          <DialogTitle>Status das tarefas</DialogTitle>
        </DialogHeader>

        <p className="text-xs text-gray-500 -mt-2">
          A <strong>chave</strong> não muda depois de criada — é o valor gravado nas tarefas.
          Renomear altera apenas o nome exibido.
        </p>

        {erro && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5">
            {erro}
          </p>
        )}

        {carregando ? (
          <div className="flex items-center gap-2 text-xs text-gray-500 py-6 justify-center">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : (
          <div className="space-y-1.5">
            {[...itens]
              .sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
              .map((s, idx) => (
                <div
                  key={s.id}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border px-2 py-1.5',
                    s.ativo === false ? 'bg-gray-50 opacity-70' : 'bg-white',
                  )}
                  style={{ borderColor: '#E5E7EB' }}
                >
                  <span className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => mover(s, -1)}
                      disabled={idx === 0 || salvando}
                      className="text-gray-300 hover:text-gray-700 disabled:opacity-30 leading-none"
                      title="Subir"
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      onClick={() => mover(s, 1)}
                      disabled={idx === itens.length - 1 || salvando}
                      className="text-gray-300 hover:text-gray-700 disabled:opacity-30 leading-none"
                      title="Descer"
                    >
                      ▼
                    </button>
                  </span>

                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ background: s.cor || '#6B7280' }}
                  />

                  {editandoId === s.id ? (
                    <input
                      autoFocus
                      defaultValue={s.rotulo}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          const v = (e.target as HTMLInputElement).value.trim()
                          if (v) await atualizar(s.id, { rotulo: v })
                          setEditandoId(null)
                        }
                        if (e.key === 'Escape') setEditandoId(null)
                      }}
                      className="flex-1 h-7 rounded border border-gray-300 px-1.5 text-xs"
                    />
                  ) : (
                    <span className="flex-1 text-xs font-medium text-gray-800 truncate">
                      {s.rotulo}
                      <span className="ml-2 text-[10px] font-normal text-gray-400">{s.chave}</span>
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => atualizar(s.id, { ativo: s.ativo === false })}
                    disabled={salvando}
                    className={cn(
                      'text-[10px] font-semibold px-1.5 py-0.5 rounded',
                      s.ativo === false
                        ? 'bg-gray-200 text-gray-600'
                        : 'bg-emerald-50 text-emerald-700',
                    )}
                    title={s.ativo === false ? 'Reativar' : 'Desativar'}
                  >
                    {s.ativo === false ? 'inativo' : 'ativo'}
                  </button>

                  <button
                    type="button"
                    onClick={() => atualizar(s.id, { finaliza: !s.finaliza })}
                    disabled={salvando}
                    className={cn(
                      'text-[10px] font-semibold px-1.5 py-0.5 rounded',
                      s.finaliza ? 'bg-sky-50 text-sky-700' : 'bg-gray-100 text-gray-500',
                    )}
                    title="Status que encerra a tarefa"
                  >
                    finaliza
                  </button>

                  {editandoId === s.id ? (
                    <button
                      type="button"
                      onClick={() => setEditandoId(null)}
                      className="text-gray-400 hover:text-gray-700"
                      title="Cancelar"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditandoId(s.id)}
                      className="text-gray-400 hover:text-[#1B5E20]"
                      title="Renomear (Enter salva)"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => apagar(s)}
                    disabled={salvando}
                    className="text-gray-400 hover:text-red-600"
                    title="Apagar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
          </div>
        )}

        <div className="border-t pt-3 mt-1">
          <p className="text-xs font-semibold text-gray-700 mb-1.5">Novo status</p>
          <div className="flex items-end gap-1.5">
            <input
              value={novo.rotulo}
              onChange={(e) => setNovo({ ...novo, rotulo: e.target.value })}
              placeholder="Nome (ex.: Em revisão)"
              className="flex-1 h-8 rounded border border-gray-300 px-2 text-xs"
            />
            <input
              value={novo.rotulo_curto}
              onChange={(e) => setNovo({ ...novo, rotulo_curto: e.target.value })}
              placeholder="Curto"
              className="w-24 h-8 rounded border border-gray-300 px-2 text-xs"
            />
            <select
              value={novo.cor}
              onChange={(e) => setNovo({ ...novo, cor: e.target.value })}
              className="h-8 rounded border border-gray-300 px-1 text-xs"
            >
              {CORES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Button
              type="button"
              onClick={criar}
              disabled={salvando}
              className="h-8 px-3 bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-xs"
            >
              {salvando ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Criar
                </>
              )}
            </Button>
          </div>
        </div>

        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={aoFechar} className="h-8 text-xs">
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
