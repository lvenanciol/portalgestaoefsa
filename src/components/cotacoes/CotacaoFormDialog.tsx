import React, { useState, useEffect, useMemo } from 'react'
import pb from '@/lib/pocketbase/client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { useApp } from '@/context/AppContext'
import { Plus, Trash2, Loader2, Link2, Search, X, Paperclip } from 'lucide-react'
import { criarCotacao, proximoNumero, type ItemCotacao } from '@/services/cotacoes-service'

// ============================================================================
// NOVA COTAÇÃO — layout no padrão da tela Tarefas (11/12/2026)
// ============================================================================
//
// ITEM (a) DO DONO — "ao listar o dropdown empresas e o campo centro de
// resultado utilizar o mesmo padrão/layout utilizado na tela tarefas, ou seja,
// ícone à esquerda do nome da empresa e buscar no Sankhya casafruti a lista de
// centros de resultado":
//
//   · empresa: `EmpresaIcon` (mesma logomarca/emblema/sigla de Tarefas);
//   · centro de resultado: `GET /backend/v1/cotacoes/centros-resultado?empresa=`
//     — a rota escolhe a TSICUS do banco CASAFRUTI quando a empresa é Casafruti
//     e a do EXTRAFRUTI para as demais. Trocar de empresa limpa o centro, pois
//     o código de um banco não existe no outro.
//
// ITEM (b) DO DONO — "permitir anexar qualquer tipo de arquivo":
//   input múltiplo sem `accept` (qualquer mimeType), até 10 arquivos e 50 MB
//   cada, enviados por FormData.
//
// ITEM (c) — os alertas aos responsáveis/aprovadores/parceiros rodam no hook
// `cotacoes_notificacoes.js`, não aqui.
// ============================================================================

interface Opcao {
  id: string
  nome: string
  nome_limpo?: string
  email?: string
  tipo?: string
  empresa?: string
  parceiro_id?: string
}

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCriada?: (cotacao: any) => void
  projetoFixo?: { id: string; nome: string }
  tarefaFixa?: { id: string; titulo: string }
  ataFixa?: { id: string; titulo: string }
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
  const [centro, setCentro] = useState('')
  const [centroCodigo, setCentroCodigo] = useState('')
  const [centros, setCentros] = useState<{ codigo: string; descricao: string }[]>([])
  const [carregandoCentro, setCarregandoCentro] = useState(false)
  const [centroErro, setCentroErro] = useState('')
  const [centroBanco, setCentroBanco] = useState('')
  const [buscaCentro, setBuscaCentro] = useState('')
  const [prioridade, setPrioridade] = useState('Normal')
  const [prazoResposta, setPrazoResposta] = useState('')
  const [dataNecessidade, setDataNecessidade] = useState('')
  const [projetoId, setProjetoId] = useState(projetoFixo?.id || '')
  const [tarefaId, setTarefaId] = useState(tarefaFixa?.id || '')
  const [ataId, setAtaId] = useState(ataFixa?.id || '')
  const [aprovadorIds, setAprovadorIds] = useState<string[]>([])
  const [prazoAprovacao, setPrazoAprovacao] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [parceiroIds, setParceiroIds] = useState<string[]>([])
  const [observacoes, setObservacoes] = useState('')
  const [itens, setItens] = useState<ItemCotacao[]>([novoItem()])

  // ANEXOS (item b): qualquer tipo de arquivo. O campo `anexos` da coleção
  // aceita 10 arquivos de 50 MB, sem restrição de mimeType — por isso o input
  // não tem `accept`.
  const [anexos, setAnexos] = useState<File[]>([])
  const [erroAnexo, setErroAnexo] = useState('')

  const [usuarios, setUsuarios] = useState<Opcao[]>([])
  const [parceiros, setParceiros] = useState<Opcao[]>([])
  const [usuariosPorParceiro, setUsuariosPorParceiro] = useState<Record<string, Opcao[]>>({})
  const [vinculos, setVinculos] = useState<{ projetos: any[]; tarefas: any[]; atas: any[] }>({
    projetos: [],
    tarefas: [],
    atas: [],
  })
  const [vinculoFiltrado, setVinculoFiltrado] = useState(false)
  const [vinculoMotivo, setVinculoMotivo] = useState('')

  const trocarEmpresa = (nova: string) => {
    // o código de um banco não existe no outro: trocar de empresa limpa o centro
    setEmpresa(nova)
    setCentro('')
    setCentroCodigo('')
    setBuscaCentro('')
  }

  const nomeDe = (id: string) =>
    (usuarios.filter((u) => u.id === id)[0] || ({} as Opcao)).nome || id

  const carregarCentros = async (emp: string) => {
    setCarregandoCentro(true)
    setCentroErro('')
    try {
      const r: any = await pb.send(
        '/backend/v1/cotacoes/centros-resultado?empresa=' + encodeURIComponent(emp || ''),
        { method: 'GET' },
      )
      if (r && r.ok) {
        setCentros(r.itens || [])
        setCentroBanco(
          String(
            r.banco ||
              (String(emp).toLowerCase().indexOf('casafruti') >= 0 ? 'casafruti' : 'extrafruti'),
          ),
        )
        if (r.erro) setCentroErro(String(r.erro))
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
  }

  const carregarVinculos = async () => {
    const ids = [...parceiroIds, ...aprovadorIds].filter(Boolean)
    try {
      const qs =
        '?pessoas=' +
        encodeURIComponent(ids.join(',')) +
        '&responsavel=' +
        encodeURIComponent(responsavel || '')
      const r: any = await pb.send('/backend/v1/cotacoes/vinculos' + qs, { method: 'GET' })
      setVinculos({
        projetos: (r && r.projetos) || [],
        tarefas: (r && r.tarefas) || [],
        atas: (r && r.atas) || [],
      })
      setVinculoFiltrado(!!(r && r.filtrado))
      setVinculoMotivo(String((r && r.motivo) || ''))
      // se o vínculo escolhido deixou de ser permitido, limpa
      setProjetoId((a) =>
        a && projetoFixo?.id !== a && !(r.projetos || []).some((p: any) => p.id === a) ? '' : a,
      )
      setTarefaId((a) =>
        a && tarefaFixa?.id !== a && !(r.tarefas || []).some((t: any) => t.id === a) ? '' : a,
      )
      setAtaId((a) =>
        a && ataFixa?.id !== a && !(r.atas || []).some((x: any) => x.id === a) ? '' : a,
      )
    } catch (_) {
      setVinculos({ projetos: [], tarefas: [], atas: [] })
    }
  }

  useEffect(() => {
    if (!open) return
    setErro('')
    proximoNumero()
      .then(setNumeroPrevisto)
      .catch(() => setNumeroPrevisto(''))
    ;(async () => {
      try {
        const r: any = await pb.send('/backend/v1/cotacoes/pessoas', { method: 'GET' })
        setUsuarios((r && r.usuarios) || [])
        setParceiros((r && r.parceiros) || [])
        setUsuariosPorParceiro((r && r.usuarios_por_parceiro) || {})
      } catch (_p) {
        /* sem pessoas: os seletores ficam vazios, não bloqueia */
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    void carregarCentros(empresa)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, empresa])

  useEffect(() => {
    if (!open) return
    void carregarVinculos()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, responsavel, parceiroIds.join(','), aprovadorIds.join(',')])

  const limpar = () => {
    setTitulo('')
    setDescricao('')
    setEmpresa('')
    setCentro('')
    setCentroCodigo('')
    setPrioridade('Normal')
    setPrazoResposta('')
    setDataNecessidade('')
    setProjetoId(projetoFixo?.id || '')
    setTarefaId(tarefaFixa?.id || '')
    setAtaId(ataFixa?.id || '')
    setAprovadorIds([])
    setPrazoAprovacao('')
    setResponsavel('')
    setParceiroIds([])
    setObservacoes('')
    setItens([novoItem()])
    setAnexos([])
    setErroAnexo('')
    setErro('')
  }

  const centrosFiltrados = useMemo(() => {
    const t = buscaCentro.trim().toLowerCase()
    if (!t) return centros
    return centros.filter(
      (c) =>
        String(c.descricao).toLowerCase().indexOf(t) >= 0 ||
        String(c.codigo).toLowerCase().indexOf(t) >= 0,
    )
  }, [centros, buscaCentro])

  const totalEstimado = itens.reduce((s, i) => {
    const q = Number(i.quantidade) || 0
    const v = Number(i.valor_estimado_unitario) || 0
    return s + q * v
  }, 0)

  const fmt = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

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
        arquivos: anexos,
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

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[920px] max-h-[92vh] overflow-y-auto bg-background border-border">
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div className="sm:col-span-2">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Título da cotação
            </Label>
            <Input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ex.: Embalagens plásticas retornáveis"
              className="mt-1"
            />
          </div>

          {/* EMPRESA — ícone igual ao de Tarefas (item a) */}
          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Empresa
            </Label>
            <Select value={empresa || ' '} onValueChange={(v) => trocarEmpresa(v === ' ' ? '' : v)}>
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Selecione a empresa..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value=" ">
                  <div className="flex items-center gap-2">
                    <EmpresaIcon nome="Todas" className="h-4 w-4" />
                    <span>Todas / Grupo Consolidado</span>
                  </div>
                </SelectItem>
                {empresas.map((e: any) => (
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

          {/* CENTRO DE RESULTADO — TSICUS do banco da empresa (item a) */}
          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
              <span>Centro de resultado</span>
              {centroBanco ? (
                <span className="text-[9.5px] font-normal normal-case text-muted-foreground">
                  {centroBanco === 'casafruti' ? 'Sankhya Casafruti' : 'Sankhya Extrafruti'}
                </span>
              ) : null}
            </Label>
            <Select
              value={centro || ' '}
              onValueChange={(v) => {
                if (v === ' ') {
                  setCentro('')
                  setCentroCodigo('')
                  return
                }
                setCentro(v)
                const achado = centros.filter((c) => c.descricao === v)[0]
                setCentroCodigo(achado ? String(achado.codigo) : '')
              }}
            >
              <SelectTrigger className="mt-1">
                <SelectValue placeholder={carregandoCentro ? 'Buscando...' : 'Selecione...'} />
              </SelectTrigger>
              <SelectContent className="max-h-[300px]">
                <div className="px-2 py-1.5 sticky top-0 bg-popover z-10">
                  <div className="relative">
                    <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={buscaCentro}
                      onChange={(e) => setBuscaCentro(e.target.value)}
                      placeholder="Buscar centro..."
                      className="h-7 pl-7 text-xs"
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                  </div>
                </div>
                <SelectItem value=" ">
                  <span className="text-muted-foreground">Nenhum</span>
                </SelectItem>
                {centrosFiltrados.slice(0, 200).map((c) => (
                  <SelectItem key={c.codigo} value={c.descricao}>
                    <span className="font-mono text-[10px] text-muted-foreground mr-1.5">
                      {c.codigo}
                    </span>
                    {c.descricao}
                  </SelectItem>
                ))}
                {centrosFiltrados.length === 0 && !carregandoCentro ? (
                  <div className="px-2 py-2 text-[11px] text-muted-foreground">
                    Nenhum centro encontrado
                  </div>
                ) : null}
              </SelectContent>
            </Select>
            {centroErro ? <p className="mt-1 text-[10.5px] text-amber-700">{centroErro}</p> : null}
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Prioridade
            </Label>
            <Select value={prioridade} onValueChange={setPrioridade}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Baixa">Baixa</SelectItem>
                <SelectItem value="Normal">Normal</SelectItem>
                <SelectItem value="Alta">Alta</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Prazo para resposta
            </Label>
            <Input
              type="date"
              value={prazoResposta}
              onChange={(e) => setPrazoResposta(e.target.value)}
              className="mt-1"
            />
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Data de necessidade
            </Label>
            <Input
              type="date"
              value={dataNecessidade}
              onChange={(e) => setDataNecessidade(e.target.value)}
              className="mt-1"
            />
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Responsável
            </Label>
            <Select
              value={responsavel || ' '}
              onValueChange={(v) => setResponsavel(v === ' ' ? '' : v)}
            >
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Quem conduz" />
              </SelectTrigger>
              <SelectContent className="max-h-[280px]">
                <SelectItem value=" ">Nenhum</SelectItem>
                {usuarios.map((u) => (
                  <SelectItem key={u.id} value={u.nome_limpo || u.nome}>
                    {u.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Aprovador(es)
            </Label>
            <Select
              value=""
              onValueChange={(v) => {
                if (!v || aprovadorIds.indexOf(v) >= 0) return
                setAprovadorIds([...aprovadorIds, v])
              }}
            >
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Quem decide" />
              </SelectTrigger>
              <SelectContent className="max-h-[280px]">
                {usuarios.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {aprovadorIds.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {aprovadorIds.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10.5px]"
                  >
                    {nomeDe(id)}
                    <button
                      type="button"
                      onClick={() => setAprovadorIds(aprovadorIds.filter((x) => x !== id))}
                      className="text-muted-foreground hover:text-red-600"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Prazo de aprovação
            </Label>
            <Input
              type="date"
              value={prazoAprovacao}
              onChange={(e) => setPrazoAprovacao(e.target.value)}
              className="mt-1"
            />
          </div>

          <div className="sm:col-span-2">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Parceiros / contatos responsáveis
            </Label>
            <Select
              value=""
              onValueChange={(v) => {
                if (!v || parceiroIds.indexOf(v) >= 0) return
                setParceiroIds([...parceiroIds, v])
              }}
            >
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Quem acompanha do lado do contato" />
              </SelectTrigger>
              <SelectContent className="max-h-[280px]">
                {parceiros.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                    {p.tipo ? ' · ' + p.tipo : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {parceiroIds.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {parceiroIds.map((id) => {
                  const p = parceiros.filter((x) => x.id === id)[0]
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10.5px]"
                    >
                      {p ? p.nome : id}
                      <button
                        type="button"
                        onClick={() => setParceiroIds(parceiroIds.filter((x) => x !== id))}
                        className="text-muted-foreground hover:text-red-600"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )
                })}
              </div>
            ) : null}
          </div>

          <div className="sm:col-span-2">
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

        {/* ---------------- VÍNCULOS (item d) ---------------- */}
        <div className="mt-4 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Vínculo (opcional)
              </span>
            </div>
            {!vinculoFiltrado ? (
              <span className="text-[10px] text-amber-700">
                Escolha responsável, parceiro ou aprovador para ver os vínculos
              </span>
            ) : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-[10.5px] text-muted-foreground">Projeto</Label>
              <Select
                value={projetoId || 'nenhum'}
                onValueChange={(v) => setProjetoId(v === 'nenhum' ? '' : v)}
                disabled={!vinculoFiltrado}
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
                disabled={!vinculoFiltrado}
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
                disabled={!vinculoFiltrado}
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
          {!vinculoFiltrado && vinculoMotivo ? (
            <p className="mt-2 text-[10.5px] text-muted-foreground">{vinculoMotivo}</p>
          ) : null}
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

        {/* ---------------- ANEXOS (item b) ---------------- */}
        <div className="mt-4">
          <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Anexos
          </Label>
          <p className="text-[10.5px] text-muted-foreground mt-0.5">
            Qualquer tipo de arquivo · até 10 arquivos · 50 MB cada
          </p>

          <label
            className={
              'mt-1.5 flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed ' +
              'border-border bg-muted/20 px-4 py-5 cursor-pointer hover:border-[#1B5E20]/50 transition-colors'
            }
          >
            <Paperclip className="h-4 w-4 text-muted-foreground" />
            <span className="text-[11.5px] text-muted-foreground">
              Clique para escolher arquivos
            </span>
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(ev) => {
                const escolhidos = Array.from(ev.target.files || [])
                if (!escolhidos.length) return
                const juntos = [...anexos, ...escolhidos]
                if (juntos.length > 10) {
                  setErroAnexo('Máximo de 10 anexos por cotação.')
                  return
                }
                const grande = escolhidos.find((f) => f.size > 50 * 1024 * 1024)
                if (grande) {
                  setErroAnexo('O arquivo "' + grande.name + '" passa de 50 MB.')
                  return
                }
                setErroAnexo('')
                setAnexos(juntos)
                ev.target.value = ''
              }}
            />
          </label>

          {erroAnexo ? <p className="mt-1 text-[11px] text-red-600">{erroAnexo}</p> : null}

          {anexos.length > 0 ? (
            <div className="mt-2 space-y-1">
              {anexos.map((f, idx) => (
                <div
                  key={f.name + '-' + idx}
                  className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5"
                >
                  <Paperclip className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-[11.5px] text-foreground truncate flex-1">{f.name}</span>
                  <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                    {(f.size / 1024).toFixed(0)} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnexos(anexos.filter((_, i) => i !== idx))}
                    className="text-muted-foreground hover:text-red-600 shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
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
