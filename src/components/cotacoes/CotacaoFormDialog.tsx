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
// NOVA COTAÇÃO — layout no padrão da tela Tarefas (11/12/2026)
// ============================================================================
// a) empresa com ícone à esquerda + centro de resultado do Sankhya DA EMPRESA
//    (Casafruti → TSICUS banco CASAFRUTI; outra → TSICUS banco EXTRAFRUTI);
// b) Empresa · Centro de Resultado · Prioridade na MESMA linha;
// c) Prazo resposta · Data da necessidade · Prazo de aprovação na MESMA linha;
// d) projeto/tarefa/ata só das pessoas envolvidas;
// e) responsável + parceiros/contatos responsáveis iguais aos de Tarefas;
// f) aprovador com multisseleção;
// g) Responsável · Parceiros/Contatos · Aprovador na MESMA linha.
// ============================================================================

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCriada?: (cotacao: any) => void
  projetoFixo?: { id: string; nome: string }
  tarefaFixa?: { id: string; titulo: string }
  ataFixa?: { id: string; titulo: string }
}

interface Opcao {
  id: string
  nome: string
  sub?: string
  podeAprovar?: boolean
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

/**
 * Seletor compacto (popover com busca) usado nos três campos de pessoa.
 * Existe como componente próprio porque os três são idênticos na mecânica e
 * repetir o markup três vezes foi a origem do arquivo inflado.
 */
function Seletor({
  rotulo,
  opcoes,
  valores,
  multi,
  placeholder,
  onChange,
  contador,
}: {
  rotulo: string
  opcoes: Opcao[]
  valores: string[]
  multi?: boolean
  placeholder: string
  onChange: (ids: string[]) => void
  contador?: string
}) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return opcoes
    return opcoes.filter(
      (o) =>
        o.nome.toLowerCase().indexOf(t) >= 0 ||
        String(o.sub || '')
          .toLowerCase()
          .indexOf(t) >= 0,
    )
  }, [opcoes, busca])

  const nomeDe = (id: string) => (opcoes.filter((o) => o.id === id)[0] || ({} as Opcao)).nome
  const texto =
    valores.length === 0
      ? placeholder
      : multi
        ? valores.length + ' selecionado(s)'
        : limparTextoResponsavel(nomeDe(valores[0])) || nomeDe(valores[0])

  const alternar = (id: string) => {
    if (multi)
      onChange(valores.indexOf(id) >= 0 ? valores.filter((x) => x !== id) : [...valores, id])
    else {
      onChange(valores[0] === id ? [] : [id])
      setAberto(false)
    }
  }

  return (
    <div className="space-y-1.5 w-full sm:w-auto sm:flex-1">
      <div className="flex items-center justify-between gap-1">
        <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {rotulo}
        </Label>
        {contador ? <span className="text-[10px] font-bold text-[#1B5E20]">{contador}</span> : null}
      </div>
      <Popover modal open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            className="mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60"
          >
            <span className={cn('truncate', valores.length === 0 && 'text-muted-foreground')}>
              {texto}
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-1" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[calc(100vw-3rem)] sm:w-[420px] p-2 bg-white" align="start">
          <div className="space-y-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-3" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome ou empresa..."
                className="h-9 pl-8 text-xs bg-gray-50"
              />
            </div>
            <div
              className="max-h-60 overflow-y-auto overscroll-contain space-y-1"
              onWheel={(e) => e.stopPropagation()}
            >
              {!multi ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange([])
                    setAberto(false)
                  }}
                  className={cn(
                    'w-full text-left p-2 rounded-md text-xs',
                    valores.length === 0
                      ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                      : 'hover:bg-gray-50 text-gray-500 italic',
                  )}
                >
                  Não definido
                </button>
              ) : null}
              {filtradas.length === 0 ? (
                <p className="text-[11px] text-gray-400 text-center py-3">Nenhum encontrado.</p>
              ) : null}
              {filtradas.map((o) => {
                const sel = valores.indexOf(o.id) >= 0
                const bloqueado = o.podeAprovar === false
                return (
                  <button
                    key={o.id}
                    type="button"
                    disabled={bloqueado}
                    title={
                      bloqueado
                        ? 'Este contato não tem usuário do portal vinculado — não conseguiria aprovar.'
                        : ''
                    }
                    onClick={() => !bloqueado && alternar(o.id)}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 p-2 rounded-md text-xs text-left',
                      bloqueado && 'opacity-40 cursor-not-allowed',
                      sel
                        ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                        : 'hover:bg-gray-50 text-gray-800',
                    )}
                  >
                    <div className="flex items-center gap-2 truncate">
                      {multi ? (
                        <span
                          className={cn(
                            'h-4 w-4 rounded-xs border flex items-center justify-center text-[10px] shrink-0',
                            sel ? 'bg-[#1B5E20] border-[#1B5E20] text-white' : 'border-gray-300',
                          )}
                        >
                          {sel ? '✓' : ''}
                        </span>
                      ) : null}
                      <span className="truncate">{o.nome}</span>
                    </div>
                    <span className="text-[10px] text-gray-400 shrink-0 ml-2">{o.sub || ''}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {multi && valores.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {valores.map((id) => (
            <span
              key={id}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200"
            >
              {limparTextoResponsavel(nomeDe(id)) || nomeDe(id)}
              <button
                type="button"
                onClick={() => onChange(valores.filter((x) => x !== id))}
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
  )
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
  const [centro, setCentro] = useState('')
  const [centroCodigo, setCentroCodigo] = useState('')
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

  const [usuarios, setUsuarios] = useState<Opcao[]>([])
  const [parceiros, setParceiros] = useState<Opcao[]>([])
  const [usuariosPorParceiro, setUsuariosPorParceiro] = useState<Record<string, any[]>>({})
  const [centros, setCentros] = useState<{ codigo: string; descricao: string }[]>([])
  const [centroErro, setCentroErro] = useState('')
  const [centroBanco, setCentroBanco] = useState('')
  const [carregandoCentro, setCarregandoCentro] = useState(false)
  const [buscaCentro, setBuscaCentro] = useState('')
  const [abertoCentro, setAbertoCentro] = useState(false)
  const [vinculos, setVinculos] = useState<{ projetos: any[]; tarefas: any[]; atas: any[] }>({
    projetos: [],
    tarefas: [],
    atas: [],
  })
  const [vinculoFiltrado, setVinculoFiltrado] = useState(false)

  const trocarEmpresa = (nova: string) => {
    // o código de um banco não existe no outro: trocar de empresa limpa o centro
    setEmpresa(nova)
    setCentro('')
    setCentroCodigo('')
    setBuscaCentro('')
  }

  const opcoesPessoas = useMemo(() => {
    const vistos: Record<string, boolean> = {}
    return [...usuarios, ...parceiros].filter((o) => {
      if (vistos[o.id]) return false
      vistos[o.id] = true
      return true
    })
  }, [usuarios, parceiros])

  const nomeDe = useCallback(
    (id: string) => (opcoesPessoas.filter((o) => o.id === id)[0] || ({} as Opcao)).nome || id,
    [opcoesPessoas],
  )

  const carregarCentros = useCallback(async (emp: string) => {
    setCarregandoCentro(true)
    try {
      const r: any = await pb.send(
        '/backend/v1/cotacoes/centros-resultado?empresa=' + encodeURIComponent(emp || ''),
        { method: 'GET' },
      )
      if (r && r.ok) {
        setCentros(r.itens || [])
        setCentroErro('')
        setCentroBanco(
          String(
            r.banco ||
              (String(emp).toLowerCase().indexOf('casafruti') >= 0 ? 'casafruti' : 'extrafruti'),
          ),
        )
      } else {
        setCentros([])
        setCentroErro(String((r && r.erro) || 'Não foi possível ler os centros do Sankhya.'))
      }
    } catch (_e) {
      setCentros([])
      setCentroErro('Falha ao consultar os centros de resultado.')
    } finally {
      setCarregandoCentro(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setErro('')
    proximoNumero()
      .then(setNumeroPrevisto)
      .catch(() => setNumeroPrevisto(''))
    ;(async () => {
      try {
        const r: any = await pb.send('/backend/v1/cotacoes/pessoas', { method: 'GET' })
        setUsuarios(
          ((r && r.usuarios) || []).map((u: any) => ({
            id: u.id,
            nome: u.nome,
            sub: u.cargo || u.email,
            podeAprovar: true,
          })),
        )
        setParceiros(
          ((r && r.parceiros) || []).map((p: any) => ({
            id: p.id,
            nome: p.nome_limpo || p.nome,
            sub: p.empresa || p.tipo,
            podeAprovar: false,
          })),
        )
        setUsuariosPorParceiro((r && r.usuarios_por_parceiro) || {})
      } catch (_) {
        setUsuarios([])
        setParceiros([])
      }
    })()
  }, [open])

  useEffect(() => {
    if (!open) return
    void carregarCentros(empresa)
  }, [open, empresa, carregarCentros])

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
      setProjetoId((a) =>
        a && projetoFixo?.id !== a && !novo.projetos.some((p) => p.id === a) ? '' : a,
      )
      setTarefaId((a) =>
        a && tarefaFixa?.id !== a && !novo.tarefas.some((t) => t.id === a) ? '' : a,
      )
      setAtaId((a) => (a && ataFixa?.id !== a && !novo.atas.some((x) => x.id === a) ? '' : a))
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
    setCentro('')
    setCentroCodigo('')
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
      const respIds: string[] = []
      for (const pid of parceiroIds) {
        for (const usr of usuariosPorParceiro[pid] || []) {
          if (usr && usr.id && respIds.indexOf(String(usr.id)) < 0) respIds.push(String(usr.id))
        }
      }
      const criada = await criarCotacao({
        titulo,
        descricao,
        empresa,
        centro_resultado: centro,
        centro_resultado_codigo: centroCodigo,
        prioridade,
        prazo_resposta: prazoResposta,
        data_necessidade: dataNecessidade,
        projeto_id: projetoId,
        tarefa_id: tarefaId,
        ata_id: ataId,
        aprovador_ids: aprovadorIds,
        aprovador_id: aprovadorIds[0] || '',
        prazo_aprovacao: prazoAprovacao,
        responsavel,
        parceiros: parceiroIds,
        responsaveis_ids: respIds,
        observacoes,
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

  const atualizarItem = (chave: string, campo: keyof ItemCotacao, valor: any) =>
    setItens((prev) => prev.map((i) => (i.chave === chave ? { ...i, [campo]: valor } : i)))
  const removerItem = (chave: string) =>
    setItens((prev) => (prev.length === 1 ? prev : prev.filter((i) => i.chave !== chave)))
  const adicionarItem = () => setItens((prev) => [...prev, novoItem()])

  const totalEstimado = itens.reduce(
    (s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valor_estimado_unitario) || 0),
    0,
  )
  const fmt = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

  const centrosFiltrados = useMemo(() => {
    const t = buscaCentro.trim().toLowerCase()
    if (!t) return centros
    return centros.filter(
      (c) =>
        c.descricao.toLowerCase().indexOf(t) >= 0 || String(c.codigo).toLowerCase().indexOf(t) >= 0,
    )
  }, [centros, buscaCentro])

  const rotuloCentro = centro ? (centroCodigo ? centroCodigo + ' · ' : '') + centro : ''

  const opcoesAprovador = useMemo(
    () =>
      opcoesPessoas.map((o) => ({
        ...o,
        podeAprovar:
          usuarios.some((u) => u.id === o.id) || (usuariosPorParceiro[o.id] || []).length > 0,
      })),
    [opcoesPessoas, usuarios, usuariosPorParceiro],
  )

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

          {/* LINHA 1 — EMPRESA · CENTRO DE RESULTADO · PRIORIDADE */}
          <div className="flex flex-col sm:flex-row sm:items-start gap-3">
            <div className="space-y-1.5 w-full sm:w-auto sm:min-w-[190px]">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Empresa
              </Label>
              <Select
                value={empresa || ' '}
                onValueChange={(v) => trocarEmpresa(v === ' ' ? '' : v)}
              >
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

            <div className="space-y-1.5 w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Centro de resultado
              </Label>
              <Popover modal open={abertoCentro} onOpenChange={setAbertoCentro}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    className="mt-1 w-full justify-between h-10 bg-gray-50/80 border-gray-200 font-normal text-xs text-gray-700 hover:bg-gray-100/60"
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
                    <p className="text-[10px] text-gray-400 px-1">
                      {carregandoCentro
                        ? 'Lendo o Sankhya...'
                        : centroBanco === 'casafruti'
                          ? 'Fonte: TSICUS do banco Casafruti'
                          : 'Fonte: TSICUS do banco Extrafruti'}
                    </p>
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
                          setCentro('')
                          setCentroCodigo('')
                          setAbertoCentro(false)
                        }}
                        className={cn(
                          'w-full text-left p-2 rounded-md text-xs',
                          !centro
                            ? 'bg-emerald-50 text-[#1B5E20] font-bold'
                            : 'hover:bg-gray-50 text-gray-500 italic',
                        )}
                      >
                        Nenhum
                      </button>
                      {centrosFiltrados.map((c) => {
                        const sel = centroCodigo === c.codigo && !!centro
                        return (
                          <button
                            key={c.codigo + '-' + c.descricao}
                            type="button"
                            onClick={() => {
                              setCentro(c.descricao)
                              setCentroCodigo(c.codigo)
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

            <div className="space-y-1.5 w-full sm:w-auto shrink-0">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Prioridade
              </Label>
              <div className="mt-1 grid grid-cols-3 gap-1 bg-gray-100/90 p-1 rounded-lg border border-gray-200/80">
                {[
                  { v: 'Baixa', c: 'bg-white text-gray-800 shadow-xs border border-gray-200/60' },
                  { v: 'Normal', c: 'bg-[#1B5E20] text-white shadow-xs' },
                  { v: 'Alta', c: 'bg-red-600 text-white shadow-xs' },
                ].map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setPrioridade(o.v)}
                    className={cn(
                      'px-3 py-1.5 text-xs font-semibold rounded-md transition-all text-center',
                      prioridade === o.v ? o.c : 'text-gray-500 hover:text-gray-800',
                    )}
                  >
                    {o.v}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* LINHA 2 — PRAZOS */}
          <div className="flex flex-col sm:flex-row gap-3">
            {[
              ['Prazo para resposta', prazoResposta, setPrazoResposta],
              ['Data da necessidade', dataNecessidade, setDataNecessidade],
              ['Prazo de aprovação', prazoAprovacao, setPrazoAprovacao],
            ].map(([rot, val, set]: any) => (
              <div key={rot} className="space-y-1.5 w-full sm:w-auto sm:flex-1">
                <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {rot}
                </Label>
                <Input
                  type="date"
                  value={val}
                  onChange={(e) => set(e.target.value)}
                  className="mt-1 h-10 bg-gray-50/80"
                />
              </div>
            ))}
          </div>

          {/* LINHA 3 — RESPONSÁVEL · PARCEIROS/CONTATOS · APROVADOR */}
          <div className="flex flex-col sm:flex-row gap-3">
            <Seletor
              rotulo="Responsável"
              opcoes={opcoesPessoas}
              valores={responsavel ? [responsavel] : []}
              placeholder="Não definido"
              onChange={(ids) => setResponsavel(ids.length ? nomeDe(ids[0]) : '')}
            />
            <Seletor
              rotulo="Parceiros/Contatos responsáveis"
              opcoes={opcoesPessoas}
              valores={parceiroIds}
              multi
              placeholder="Buscar parceiro..."
              contador={parceiroIds.length + ' selecionado(s)'}
              onChange={(ids) => {
                setParceiroIds(ids)
                if (!responsavel && ids.length) setResponsavel(nomeDe(ids[0]))
              }}
            />
            <Seletor
              rotulo="Aprovador"
              opcoes={opcoesAprovador}
              valores={aprovadorIds}
              multi
              placeholder="Quem decide"
              contador={aprovadorIds.length + ' aprovador(es)'}
              onChange={setAprovadorIds}
            />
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

        {/* VÍNCULOS — só as pessoas envolvidas */}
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
            {[
              ['Projeto', projetoId, setProjetoId, vinculos.projetos, 'nome', 'Nenhum'],
              ['Tarefa', tarefaId, setTarefaId, vinculos.tarefas, 'titulo', 'Nenhuma'],
              ['Ata & Reunião', ataId, setAtaId, vinculos.atas, 'titulo', 'Nenhuma'],
            ].map(([rot, val, set, lista, campo, vazio]: any) => (
              <div key={rot}>
                <Label className="text-[10.5px] text-muted-foreground">{rot}</Label>
                <Select value={val || 'nenhum'} onValueChange={(v) => set(v === 'nenhum' ? '' : v)}>
                  <SelectTrigger className="mt-1 h-9">
                    <SelectValue placeholder={vazio} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nenhum">{vazio}</SelectItem>
                    {(lista || []).map((x: any) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x[campo]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
        </div>

        {/* ITENS */}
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
