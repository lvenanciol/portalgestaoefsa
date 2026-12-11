import React, { useState, useEffect, useMemo, useCallback } from 'react'
import pb from '@/lib/pocketbase/client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { useApp } from '@/context/AppContext'
import { limparTextoResponsavel } from '@/lib/responsavel-utils'
import { cn } from '@/lib/utils'
import { Plus, Trash2, Loader2, Link2, ChevronDown, Search, X } from 'lucide-react'
import { criarCotacao, proximoNumero, type ItemCotacao } from '@/services/cotacoes-service'

// ============================================================================
// NOVA COTAÇÃO — layout alinhado ao da tela Tarefas (11/12/2026)
// ============================================================================
//
// O QUE MUDOU (TAREFA COTAÇÃO do dono):
//   a) empresa com o ÍCONE à esquerda do nome (mesmo padrão de Tarefas) e
//      centro de resultado vindo do Sankhya CASAFRUTI (TSICUS);
//   b) Empresa · Centro de Resultado · Prioridade na MESMA linha, cada campo
//      com largura proporcional ao próprio conteúdo;
//   c) Prazo para resposta · Data da necessidade · Prazo de aprovação na
//      mesma linha, mesma regra de largura;
//   d) projeto/tarefa/ata só aparecem quando os ENVOLVIDOS são parte da
//      cotação — a lista vem de /backend/v1/cotacoes/vinculos, que aplica a
//      mesma régua de `tarefas` (parceiros + responsável);
//   e) "responsável" e "parceiros/contatos responsáveis" iguais aos de Tarefas;
//   f) aprovador com MULTISSELEÇÃO (um ou mais aprovadores);
//   g) Responsável · Parceiros/Contatos · Aprovador na mesma linha.
//
// POR QUE AS LISTAS VÊM DO SERVIDOR: `users.listRule` é `id = @request.auth.id`
// — a tela não lista nem expande outra pessoa. Os endpoints de cotação
// devolvem só o que a cotação precisa (nome, e-mail, cargo).
// ============================================================================

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCriada?: (cotacao: any) => void
  projetoFixo?: { id: string; nome: string }
  tarefaFixa?: { id: string; titulo: string }
  ataFixa?: { id: string; titulo: string }
}

interface Pessoa {
  id: string
  nome: string
  nome_limpo?: string
  email?: string
  cargo?: string
  tipo?: string
  empresa?: string
  parceiro_id?: string
}

function novoItem(): ItemCotacao {
  return {
    chave: Math.random().toString(36).slice(2),
    descricao: '',
    especificacao: '',
    quantidade: 1,
    unidade: 'un',
    valor_estimado_unitario: '',
  }
}

export function CotacaoFormDialog({
  open,
  onOpenChange,
  onCriada,
  projetoFixo,
  tarefaFixa,
  ataFixa,
}: Props) {
  const { empresas } = useApp()

  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [numeroPrevisto, setNumeroPrevisto] = useState('')

  const [titulo, setTitulo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [centroResultado, setCentroResultado] = useState('')
  const [centroResultadoCodigo, setCentroResultadoCodigo] = useState('')
  const [prioridade, setPrioridade] = useState('Normal')
  const [prazoResposta, setPrazoResposta] = useState('')
  const [dataNecessidade, setDataNecessidade] = useState('')
  const [prazoAprovacao, setPrazoAprovacao] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [parceiroIds, setParceiroIds] = useState<string[]>([])
  const [aprovadorIds, setAprovadorIds] = useState<string[]>([])
  const [projetoId, setProjetoId] = useState(projetoFixo?.id || '')
  const [tarefaId, setTarefaId] = useState(tarefaFixa?.id || '')
  const [ataId, setAtaId] = useState(ataFixa?.id || '')
  const [observacoes, setObservacoes] = useState('')
  const [itens, setItens] = useState<ItemCotacao[]>([novoItem()])

  // listas
  const [pessoas, setPessoas] = useState<{ usuarios: Pessoa[]; parceiros: Pessoa[] }>({
    usuarios: [],
    parceiros: [],
  })
  const [usuariosPorParceiro, setUsuariosPorParceiro] = useState<Record<string, any[]>>({})
  const [centros, setCentros] = useState<{ codigo: string; descricao: string }[]>([])
  const [centroErro, setCentroErro] = useState('')
  const [vinculos, setVinculos] = useState<{ projetos: any[]; tarefas: any[]; atas: any[] }>({
    projetos: [],
    tarefas: [],
    atas: [],
  })
  const [vinculoFiltrado, setVinculoFiltrado] = useState(false)

  // buscas internas
  const [buscaResp, setBuscaResp] = useState('')
  const [buscaParc, setBuscaParc] = useState('')
  const [buscaAprov, setBuscaAprov] = useState('')
  const [buscaCentro, setBuscaCentro] = useState('')
  const [abertoResp, setAbertoResp] = useState(false)
  const [abertoParc, setAbertoParc] = useState(false)
  const [abertoAprov, setAbertoAprov] = useState(false)
  const [abertoCentro, setAbertoCentro] = useState(false)

  /** id de pessoa -> nome (usuário do portal, parceiro ou fornecedor) */
  const nomePorId = useMemo(() => {
    const m: Record<string, string> = {}
    for (const u of pessoas.usuarios) m[u.id] = u.nome
    for (const p of pessoas.parceiros) m[p.id] = p.nome_limpo || p.nome
    return m
  }, [pessoas])

  const todosNomes = useMemo(() => {
    const lista = [
      ...pessoas.usuarios.map((u) => ({ id: u.id, nome: u.nome, sub: u.cargo })),
      ...pessoas.parceiros.map((p) => ({
        id: p.id,
        nome: p.nome_limpo || p.nome,
        sub: p.empresa || p.tipo,
      })),
    ]
    const vistos: Record<string, boolean> = {}
    return lista.filter((x) => {
      if (vistos[x.id]) return false
      vistos[x.id] = true
      return true
    })
  }, [pessoas])

  // ---------------------------------------------------------------------
  // CARGA DAS LISTAS — uma vez por abertura
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!open) return
    setErro('')
    proximoNumero()
      .then(setNumeroPrevisto)
      .catch(() => setNumeroPrevisto(''))

    ;(async () => {
      try {
        const r: any = await pb.send('/backend/v1/cotacoes/pessoas', { method: 'GET' })
        setPessoas({
          usuarios: (r && r.usuarios) || [],
          parceiros: (r && r.parceiros) || [],
        })
        setUsuariosPorParceiro((r && r.usuarios_por_parceiro) || {})
      } catch (_) {
        setPessoas({ usuarios: [], parceiros: [] })
      }
    })()

    ;(async () => {
      try {
        const r: any = await pb.send('/backend/v1/cotacoes/centros-resultado', { method: 'GET' })
        if (r && r.ok) {
          setCentros(r.itens || [])
          setCentroErro('')
        } else {
          setCentros([])
          setCentroErro(String((r && r.erro) || 'Não foi possível ler os centros do Sankhya.'))
        }
      } catch (e: any) {
        setCentros([])
        setCentroErro('Falha ao consultar os centros de resultado.')
      }
    })()
  }, [open])

  // ---------------------------------------------------------------------
  // VÍNCULOS FILTRADOS (item d) — recarrega quando as pessoas mudam
  // ---------------------------------------------------------------------
  const carregarVinculos = useCallback(async () => {
    const ids = [...parceiroIds, ...aprovadorIds].filter(Boolean)
    try {
      const qs =
        '?pessoas=' +
        encodeURIComponent(ids.join(',')) +
        '&responsavel=' +
        encodeURIComponent(responsavel || '')
      const r: any = await pb.send('/backend/v1/cotacoes/vinculos' + qs, { method: 'GET' })
      const novo = {
        projetos: (r && r.projetos) || [],
        tarefas: (r && r.tarefas) || [],
        atas: (r && r.atas) || [],
      }
      setVinculos(novo)
      setVinculoFiltrado(!!(r && r.filtrado))
      // se o vínculo escolhido saiu da lista, limpa (não deixa valor órfão)
      setProjetoId((atual) =>
        atual && projetoFixo?.id !== atual && !novo.projetos.some((p) => p.id === atual)
          ? ''
          : atual,
      )
      setTarefaId((atual) =>
        atual && tarefaFixa?.id !== atual && !novo.tarefas.some((t) => t.id === atual) ? '' : atual,
      )
      setAtaId((atual) =>
        atual && ataFixa?.id !== atual && !novo.atas.some((a) => a.id === atual) ? '' : atual,
      )
    } catch (_) {
      setVinculos({ projetos: [], tarefas: [], atas: [] })
    }
  }, [parceiroIds, aprovadorIds, responsavel, projetoFixo, tarefaFixa, ataFixa])

  useEffect(() => {
    if (!open) return
    carregarVinculos()
  }, [open, carregarVinculos])

  const limpar = () => {
    setTitulo('')
    setDescricao('')
    setEmpresa('')
    setCentroResultado('')
    setCentroResultadoCodigo('')
    setPrioridade('Normal')
    setPrazoResposta('')
    setDataNecessidade('')
    setPrazoAprovacao('')
    setResponsavel('')
    setParceiroIds([])
    setAprovadorIds([])
    setProjetoId(projetoFixo?.id || '')
    setTarefaId(tarefaFixa?.id || '')
    setAtaId(ataFixa?.id || '')
    setObservacoes('')
    setItens([novoItem()])
    setErro('')
  }

  const salvar = async () => {
    if (salvando) return
    setErro('')
    if (!titulo.trim()) {
      setErro('Informe o título da cotação.')
      return
    }
    const itensValidos = itens.filter((i) => String(i.descricao || '').trim())
    if (itensValidos.length === 0) {
      setErro('Inclua pelo menos um item.')
      return
    }
    setSalvando(true)
    try {
      const u = pb.authStore.record as any
      // usuários do portal ligados aos parceiros escolhidos — é a régua do item d
      const respIds: string[] = []
      for (const pid of parceiroIds) {
        for (const usr of usuariosPorParceiro[pid] || []) {
          if (usr && usr.id && respIds.indexOf(String(usr.id)) < 0) respIds.push(String(usr.id))
        }
      }
      const criada = await criarCotacao({
        titulo: titulo,
        descricao: descricao,
        empresa: empresa,
        centro_resultado: centroResultado,
        centro_resultado_codigo: centroResultadoCodigo,
        prioridade: prioridade,
        prazo_resposta: prazoResposta,
        data_necessidade: dataNecessidade,
        projeto_id: projetoId,
        tarefa_id: tarefaId,
        ata_id: ataId,
        aprovador_ids: aprovadorIds,
        aprovador_id: aprovadorIds[0] || '',
        prazo_aprovacao: prazoAprovacao,
        responsavel: responsavel,
        parceiros: parceiroIds,
        responsaveis_ids: respIds,
        observacoes: observacoes,
        solicitante_id: u?.id || '',
        status: 'aberta',
        itens: itensValidos,
      })
      limpar()
      if (onCriada) onCriada(criada)
      onOpenChange(false)
    } catch (e: any) {
      const dados = e?.response?.data || e?.data || null
      let detalhe = ''
      if (dados && typeof dados === 'object') {
        for (const campo of Object.keys(dados)) {
          const info = dados[campo]
          if (info && typeof info === 'object' && info.message)
            detalhe += (detalhe ? ' · ' : '') + campo + ': ' + info.message
        }
      }
      setErro(detalhe || e?.message || 'Não foi possível criar a cotação.')
    } finally {
      setSalvando(false)
    }
  }

  const atualizarItem = (chave: string, campo: keyof ItemCotacao, valor: any) => {
    setItens((prev) => prev.map((i) => (i.chave === chave ? { ...i, [campo]: valor } : i)))
  }
  const removerItem = (chave: string) => {
    setItens((prev) => (prev.length === 1 ? prev : prev.filter((i) => i.chave !== chave)))
  }
  const adicionarItem = () => setItens((prev) => [...prev, novoItem()])

  const totalEstimado = itens.reduce((s, i) => {
    const q = Number(i.quantidade) || 0
    const v = Number(i.valor_estimado_unitario) || 0
    return s + q * v
  }, 0)

  const fmt = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

  const filtrar = (lista: { id: string; nome: string; sub?: string }[], busca: string) => {
    const t = busca.trim().toLowerCase()
    if (!t) return lista
    return lista.filter(
      (x) =>
        String(x.nome).toLowerCase().indexOf(t) >= 0 ||
        String(x.sub || '')
          .toLowerCase()
          .indexOf(t) >= 0,
    )
  }

  const centrosFiltrados = useMemo(() => {
    const t = buscaCentro.trim().toLowerCase()
    if (!t) return centros
    return centros.filter(
      (c) =>
        c.descricao.toLowerCase().indexOf(t) >= 0 || String(c.codigo).toLowerCase().indexOf(t) >= 0,
    )
  }, [centros, buscaCentro])

  const rotuloCentro = centroResultado
    ? (centroResultadoCodigo ? centroResultadoCodigo + ' · ' : '') + centroResultado
    : ''

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[1000px] max-h-[92vh] overflow-y-auto bg-background border-border">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-xl font-bold text-foreground">Nova cotação</DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Descreva o que precisa e para quando
              </p>
            </div>
            {numeroPrevisto ? (
              <span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-1 rounded border border-border shrink-0">
                {numeroPrevisto}
              </span>
            ) : null}
          </div>
        </DialogHeader>

        <div className="space-y-3 pt-2">
          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Título da cotação
            </Label>
            <Input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ex.: Embalagens plásticas retornáveis"
              className="mt-1 h-10"
            />
          </div>

          {/* ============ LINHA 1: EMPRESA · CENTRO DE RESULTADO · PRIORIDADE ============ */}
          <div className="flex flex-col sm:flex-row sm:items-start gap-3">
            {/* EMPRESA — ícone à esquerda, mesmo padrão de Tarefas */}
            <div className="space-y-1.5 w-full sm:w-auto sm:min-w-[190px]">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Empresa
              </Label>
              <Select value={empresa || ' '} onValueChange={(v) => setEmpresa(v === ' ' ? '' : v)}>
                <SelectTrigger className="mt-1 h-10 bg-gray-50/80">
                  <div className="flex items-center gap-2 truncate">
                    <SelectValue placeholder="Selecione a empresa..." />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value=" ">
                    <div className="flex items-center gap-2">
                      <EmpresaIcon nome="Todas" className="h-4 w-4" />
                      <span>Todas / Grupo Consolidado</span>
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
            </div>

            {/* CENTRO DE RESULTADO — lista do Sankhya Casafruti (TSICUS) */}
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Centro de resultado
              </Label>
              <Popover modal open={abertoCentro} onOpenChange={setAbertoCentro}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    className={cn(
                      'mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60',
                    )}
                  >
                    <span className={cn('truncate', !rotuloCentro && 'text-muted-foreground')}>
                      {rotuloCentro || 'Selecione o centro...'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-1" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[calc(100vw-3rem)] sm:w-[420px] p-2 bg-white"
                  align="start"
                >
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-3" />
                      <Input
                        value={buscaCentro}
                        onChange={(e) => setBuscaCentro(e.target.value)}
                        placeholder="Buscar por código ou descrição..."
                        className="h-9 pl-8 text-xs bg-gray-50"
                      />
                    </div>
                    {centroErro ? (
                      <p className="text-[11px] text-amber-700 px-1 py-2">{centroErro}</p>
                    ) : null}
                    <div
                      className="max-h-64 overflow-y-auto overscroll-contain space-y-1"
                      onWheel={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCentroResultado('')
                          setCentroResultadoCodigo('')
                          setAbertoCentro(false)
                        }}
                        className={cn(
                          'w-full text-left p-2 rounded-md text-xs',
                          !centroResultado
                            ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                            : 'hover:bg-gray-50 text-gray-500 italic',
                        )}
                      >
                        Nenhum
                      </button>
                      {centrosFiltrados.length === 0 && !centroErro ? (
                        <p className="text-[11px] text-gray-400 text-center py-3">
                          Nenhum centro encontrado.
                        </p>
                      ) : null}
                      {centrosFiltrados.map((c) => {
                        const sel = centroResultadoCodigo === c.codigo && !!centroResultado
                        return (
                          <button
                            key={c.codigo + '-' + c.descricao}
                            type="button"
                            onClick={() => {
                              setCentroResultado(c.descricao)
                              setCentroResultadoCodigo(c.codigo)
                              setAbertoCentro(false)
                            }}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 p-2 rounded-md text-xs text-left',
                              sel
                                ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                                : 'hover:bg-gray-50 text-gray-800',
                            )}
                          >
                            <span className="truncate">{c.descricao}</span>
                            <span className="text-[10px] text-gray-400 shrink-0 font-mono">
                              {c.codigo}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {/* PRIORIDADE — segmento de 3 botões (padrão de Tarefas), largura do conteúdo */}
            <div className="space-y-1.5 w-full sm:w-auto shrink-0">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Prioridade
              </Label>
              <div className="mt-1 grid grid-cols-3 gap-1 bg-gray-100/90 p-1 rounded-lg border border-gray-200/80">
                {[
                  { v: 'Baixa', cor: 'bg-white text-gray-800 shadow-xs border border-gray-200/60' },
                  { v: 'Normal', cor: 'bg-[#1B5E20] text-white shadow-xs' },
                  { v: 'Alta', cor: 'bg-red-600 text-white shadow-xs' },
                ].map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setPrioridade(o.v)}
                    className={cn(
                      'px-3 py-1.5 text-xs font-semibold rounded-md transition-all text-center',
                      prioridade === o.v ? o.cor : 'text-gray-500 hover:text-gray-800',
                    )}
                  >
                    {o.v}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ============ LINHA 2: PRAZOS ============ */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Prazo para resposta
              </Label>
              <Input
                type="date"
                value={prazoResposta}
                onChange={(e) => setPrazoResposta(e.target.value)}
                className="mt-1 h-10 bg-gray-50/80"
              />
            </div>
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Data da necessidade
              </Label>
              <Input
                type="date"
                value={dataNecessidade}
                onChange={(e) => setDataNecessidade(e.target.value)}
                className="mt-1 h-10 bg-gray-50/80"
              />
            </div>
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Prazo de aprovação
              </Label>
              <Input
                type="date"
                value={prazoAprovacao}
                onChange={(e) => setPrazoAprovacao(e.target.value)}
                className="mt-1 h-10 bg-gray-50/80"
              />
            </div>
          </div>

          {/* ====== LINHA 3: RESPONSÁVEL · PARCEIROS/CONTATOS · APROVADOR ====== */}
          <div className="flex flex-col sm:flex-row gap-3">
            {/* RESPONSÁVEL — seleção única */}
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Responsável
              </Label>
              <Popover modal open={abertoResp} onOpenChange={setAbertoResp}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    className="mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60"
                  >
                    <span className={cn('truncate', !responsavel && 'text-muted-foreground')}>
                      {responsavel
                        ? limparTextoResponsavel(responsavel) || responsavel
                        : 'Não definido'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-1" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[calc(100vw-3rem)] sm:w-[360px] p-2 bg-white"
                  align="start"
                >
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-3" />
                      <Input
                        value={buscaResp}
                        onChange={(e) => setBuscaResp(e.target.value)}
                        placeholder="Buscar por nome..."
                        className="h-9 pl-8 text-xs bg-gray-50"
                      />
                    </div>
                    <div
                      className="max-h-64 overflow-y-auto overscroll-contain space-y-1"
                      onWheel={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setResponsavel('')
                          setAbertoResp(false)
                        }}
                        className={cn(
                          'w-full text-left p-2 rounded-md text-xs',
                          !responsavel
                            ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                            : 'hover:bg-gray-50 text-gray-500 italic',
                        )}
                      >
                        Não definido
                      </button>
                      {filtrar(todosNomes, buscaResp).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setResponsavel(p.nome)
                            setAbertoResp(false)
                          }}
                          className={cn(
                            'w-full flex items-center justify-between gap-2 p-2 rounded-md text-xs text-left',
                            responsavel === p.nome
                              ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                              : 'hover:bg-gray-50 text-gray-800',
                          )}
                        >
                          <span className="truncate">{p.nome}</span>
                          <span className="text-[10px] text-gray-400 shrink-0">{p.sub || ''}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {/* PARCEIROS/CONTATOS RESPONSÁVEIS — multisseleção */}
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Parceiros/Contatos responsáveis
                </Label>
                <span className="text-[10px] font-bold text-[#1B5E20]">
                  {parceiroIds.length} selecionado(s)
                </span>
              </div>
              <Popover modal open={abertoParc} onOpenChange={setAbertoParc}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    className="mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60"
                  >
                    <span
                      className={cn(
                        'truncate',
                        parceiroIds.length === 0 && 'text-muted-foreground',
                      )}
                    >
                      {parceiroIds.length === 0
                        ? 'Buscar parceiro...'
                        : parceiroIds.length + ' selecionado(s)'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-1" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[calc(100vw-3rem)] sm:w-[440px] p-2 bg-white"
                  align="start"
                >
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-3" />
                      <Input
                        value={buscaParc}
                        onChange={(e) => setBuscaParc(e.target.value)}
                        placeholder="Buscar parceiro por nome ou empresa..."
                        className="h-9 pl-8 text-xs bg-gray-50"
                      />
                    </div>
                    <div
                      className="max-h-56 overflow-y-auto overscroll-contain space-y-1"
                      onWheel={(e) => e.stopPropagation()}
                    >
                      {filtrar(todosNomes, buscaParc).map((p) => {
                        const sel = parceiroIds.indexOf(p.id) >= 0
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setParceiroIds((cur) =>
                                sel ? cur.filter((x) => x !== p.id) : [...cur, p.id],
                              )
                              if (!responsavel) setResponsavel(p.nome)
                            }}
                            className={cn(
                              'w-full flex items-center justify-between p-2 rounded-md text-xs text-left',
                              sel
                                ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                                : 'hover:bg-gray-50 text-gray-800',
                            )}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className={cn(
                                  'h-4 w-4 rounded-xs border flex items-center justify-center text-[10px] shrink-0',
                                  sel
                                    ? 'bg-[#1B5E20] border-[#1B5E20] text-white'
                                    : 'border-gray-300',
                                )}
                              >
                                {sel ? '✓' : ''}
                              </span>
                              <span className="truncate">{p.nome}</span>
                            </div>
                            <span className="text-[10px] text-gray-400 shrink-0 ml-2">
                              {p.sub || ''}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              {parceiroIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {parceiroIds.map((pid) => (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200"
                    >
                      {nomePorId[pid] || pid}
                      <button
                        type="button"
                        onClick={() => setParceiroIds((c) => c.filter((x) => x !== pid))}
                        className="hover:text-emerald-950 p-0.5 rounded-full"
                        title="Remover"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {/* APROVADOR — MULTISSELEÇÃO (item f) */}
            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Aprovador
                </Label>
                <span className="text-[10px] font-bold text-[#1B5E20]">
                  {aprovadorIds.length} aprovador(es)
                </span>
              </div>
              <Popover modal open={abertoAprov} onOpenChange={setAbertoAprov}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    className="mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60"
                  >
                    <span
                      className={cn(
                        'truncate',
                        aprovadorIds.length === 0 && 'text-muted-foreground',
                      )}
                    >
                      {aprovadorIds.length === 0
                        ? 'Quem decide'
                        : aprovadorIds.length + ' aprovador(es)'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-1" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[calc(100vw-3rem)] sm:w-[440px] p-2 bg-white"
                  align="start"
                >
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-3" />
                      <Input
                        value={buscaAprov}
                        onChange={(e) => setBuscaAprov(e.target.value)}
                        placeholder="Buscar aprovador por nome..."
                        className="h-9 pl-8 text-xs bg-gray-50"
                      />
                    </div>
                    <div
                      className="max-h-56 overflow-y-auto overscroll-contain space-y-1"
                      onWheel={(e) => e.stopPropagation()}
                    >
                      {filtrar(todosNomes, buscaAprov).map((p) => {
                        const sel = aprovadorIds.indexOf(p.id) >= 0
                        // só quem tem usuário do portal consegue aprovar de fato
                        const usrs = usuariosPorParceiro[p.id] || []
                        const ehUsuario = pessoas.usuarios.some((u) => u.id === p.id)
                        const podeAprovar = ehUsuario || usrs.length > 0
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={!podeAprovar}
                            title={
                              podeAprovar
                                ? ''
                                : 'Este contato não tem usuário do portal vinculado — não conseguiria aprovar.'
                            }
                            onClick={() => {
                              if (!podeAprovar) return
                              setAprovadorIds((cur) =>
                                sel ? cur.filter((x) => x !== p.id) : [...cur, p.id],
                              )
                            }}
                            className={cn(
                              'w-full flex items-center justify-between p-2 rounded-md text-xs text-left',
                              !podeAprovar && 'opacity-40 cursor-not-allowed',
                              sel
                                ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                                : 'hover:bg-gray-50 text-gray-800',
                            )}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className={cn(
                                  'h-4 w-4 rounded-xs border flex items-center justify-center text-[10px] shrink-0',
                                  sel
                                    ? 'bg-[#1B5E20] border-[#1B5E20] text-white'
                                    : 'border-gray-300',
                                )}
                              >
                                {sel ? '✓' : ''}
                              </span>
                              <span className="truncate">{p.nome}</span>
                            </div>
                            <span className="text-[10px] text-gray-400 shrink-0 ml-2">
                              {p.sub || (podeAprovar ? '' : 'sem login')}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              {aprovadorIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {aprovadorIds.map((aid) => (
                    <span
                      key={aid}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200"
                    >
                      {nomePorId[aid] || aid}
                      <button
                        type="button"
                        onClick={() => setAprovadorIds((c) => c.filter((x) => x !== aid))}
                        className="hover:text-emerald-950 p-0.5 rounded-full"
                        title="Remover"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Descrição
            </Label>
            <Textarea
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Contexto da necessidade"
              rows={2}
              className="mt-1"
            />
          </div>
        </div>

        {/* ---------------- VÍNCULOS (filtrados pelos envolvidos) ---------------- */}
        <div className="mt-4 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Vínculo (opcional)
              </span>
            </div>
            <span className="text-[10.5px] text-muted-foreground">
              {vinculoFiltrado
                ? 'Mostrando só projeto/tarefa/ata das pessoas envolvidas'
                : 'Escolha responsável, parceiros ou aprovador para filtrar'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-[10.5px] text-muted-foreground">Projeto</Label>
              <Select
                value={projetoId || 'nenhum'}
                onValueChange={(v) => setProjetoId(v === 'nenhum' ? '' : v)}
              >
                <SelectTrigger className="mt-1 h-9">
                  <SelectValue placeholder="Nenhum" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Nenhum</SelectItem>
                  {vinculos.projetos.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10.5px] text-muted-foreground">Tarefa</Label>
              <Select
                value={tarefaId || 'nenhum'}
                onValueChange={(v) => setTarefaId(v === 'nenhum' ? '' : v)}
              >
                <SelectTrigger className="mt-1 h-9">
                  <SelectValue placeholder="Nenhuma" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Nenhuma</SelectItem>
                  {vinculos.tarefas.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.titulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10.5px] text-muted-foreground">Ata & Reunião</Label>
              <Select
                value={ataId || 'nenhum'}
                onValueChange={(v) => setAtaId(v === 'nenhum' ? '' : v)}
              >
                <SelectTrigger className="mt-1 h-9">
                  <SelectValue placeholder="Nenhuma" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Nenhuma</SelectItem>
                  {vinculos.atas.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.titulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* ---------------- ITENS ---------------- */}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Itens da cotação
            </span>
            <span className="text-[11px] text-muted-foreground">
              Estimado: <strong className="text-foreground">{fmt(totalEstimado)}</strong>
            </span>
          </div>

          <div className="rounded-lg border border-border overflow-hidden">
            <div className="grid grid-cols-12 gap-2 px-2 py-1.5 bg-muted text-[10px] font-semibold uppercase text-muted-foreground">
              <div className="col-span-4">Descrição</div>
              <div className="col-span-3">Especificação</div>
              <div className="col-span-1">Qtd</div>
              <div className="col-span-1">Un</div>
              <div className="col-span-2">Vlr unit.</div>
              <div className="col-span-1" />
            </div>
            {itens.map((it) => (
              <div
                key={it.chave}
                className="grid grid-cols-12 gap-2 px-2 py-1.5 border-t border-border items-center"
              >
                <div className="col-span-4">
                  <Input
                    value={it.descricao}
                    onChange={(e) => atualizarItem(it.chave, 'descricao', e.target.value)}
                    placeholder="Ex.: Caixa plástica 60L"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="col-span-3">
                  <Input
                    value={it.especificacao}
                    onChange={(e) => atualizarItem(it.chave, 'especificacao', e.target.value)}
                    placeholder="PP, com tampa"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="col-span-1">
                  <Input
                    type="number"
                    min={0}
                    value={it.quantidade}
                    onChange={(e) => atualizarItem(it.chave, 'quantidade', e.target.value)}
                    className="h-8 text-xs px-1"
                  />
                </div>
                <div className="col-span-1">
                  <Input
                    value={it.unidade}
                    onChange={(e) => atualizarItem(it.chave, 'unidade', e.target.value)}
                    className="h-8 text-xs px-1"
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={it.valor_estimado_unitario}
                    onChange={(e) =>
                      atualizarItem(it.chave, 'valor_estimado_unitario', e.target.value)
                    }
                    placeholder="0,00"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-red-600"
                    onClick={() => removerItem(it.chave)}
                    disabled={itens.length === 1}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            <div className="px-2 py-1.5 border-t border-border">
              <button
                type="button"
                onClick={adicionarItem}
                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1"
              >
                <Plus className="h-3 w-3" /> Adicionar item
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Observações
          </Label>
          <Textarea
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            rows={2}
            className="mt-1"
          />
        </div>

        {erro ? (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
            {erro}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 mt-5">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button
            className="bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
            onClick={salvar}
            disabled={salvando}
          >
            {salvando ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Criando...
              </>
            ) : (
              'Criar cotação'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
