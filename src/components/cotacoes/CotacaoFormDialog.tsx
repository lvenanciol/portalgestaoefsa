import React, { useState, useEffect } from 'react'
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
import { Plus, Trash2, Loader2, Link2 } from 'lucide-react'
import { criarCotacao, proximoNumero, type ItemCotacao } from '@/services/cotacoes-service'

// ============================================================================
// NOVA COTAÇÃO — Fase 1
// ============================================================================
//
// Dois blocos: identificação (com vínculos e aprovador) e itens.
//
// O APROVADOR é escolhido AQUI — decisão do dono (10/12/2026): "o(s)
// aprovador(es) devem ser definidos no cadastro da cotação". Aprovação é
// ÚNICA nesta fase: um aprovador por cotação.
//
// Os três vínculos (projeto, tarefa, ata) são relações reais. Só carrego as
// listas quando a pessoa abre o seletor — não pesa a abertura do formulário.
// ============================================================================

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
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [numeroPrevisto, setNumeroPrevisto] = useState('')

  const [titulo, setTitulo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [centroResultado, setCentroResultado] = useState('')
  const [prioridade, setPrioridade] = useState('Normal')
  const [prazoResposta, setPrazoResposta] = useState('')
  const [dataNecessidade, setDataNecessidade] = useState('')
  const [projetoId, setProjetoId] = useState(projetoFixo?.id || '')
  const [tarefaId, setTarefaId] = useState(tarefaFixa?.id || '')
  const [ataId, setAtaId] = useState(ataFixa?.id || '')
  const [aprovadorId, setAprovadorId] = useState('')
  const [prazoAprovacao, setPrazoAprovacao] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [itens, setItens] = useState<ItemCotacao[]>([novoItem()])

  // listas dos seletores (carregadas sob demanda, uma vez)
  const [projetos, setProjetos] = useState<any[]>([])
  const [tarefas, setTarefas] = useState<any[]>([])
  const [atas, setAtas] = useState<any[]>([])
  const [usuarios, setUsuarios] = useState<any[]>([])

  useEffect(() => {
    if (!open) return
    setErro('')
    proximoNumero()
      .then(setNumeroPrevisto)
      .catch(() => setNumeroPrevisto(''))
    ;(async () => {
      try {
        const ps = await pb
          .collection('projetos')
          .getFullList({ filter: 'status != "concluido"', sort: 'nome' })
        setProjetos(ps)
      } catch (_p) {
        /* sem permissão de projetos: seletor vazio, não bloqueia */
      }
      try {
        const ts = await pb
          .collection('tarefas')
          .getFullList({ filter: 'status_kanban != "concluido"', sort: '-created' })
        setTarefas(ts)
      } catch (_t) {
        /* idem */
      }
      try {
        const as = await pb.collection('atas_reunioes').getFullList({ sort: '-data' })
        setAtas(as)
      } catch (_a) {
        /* idem */
      }
      try {
        const us = await pb.collection('users').getFullList({ sort: 'name' })
        setUsuarios(us)
      } catch (_u) {
        /* idem */
      }
    })()
  }, [open])

  const limpar = () => {
    setTitulo('')
    setDescricao('')
    setEmpresa('')
    setCentroResultado('')
    setPrioridade('Normal')
    setPrazoResposta('')
    setDataNecessidade('')
    setProjetoId(projetoFixo?.id || '')
    setTarefaId(tarefaFixa?.id || '')
    setAtaId(ataFixa?.id || '')
    setAprovadorId('')
    setPrazoAprovacao('')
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
      const criada = await criarCotacao({
        titulo: titulo,
        descricao: descricao,
        empresa: empresa,
        centro_resultado: centroResultado,
        prioridade: prioridade,
        prazo_resposta: prazoResposta,
        data_necessidade: dataNecessidade,
        projeto_id: projetoId,
        tarefa_id: tarefaId,
        ata_id: ataId,
        aprovador_id: aprovadorId,
        prazo_aprovacao: prazoAprovacao,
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

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[900px] max-h-[92vh] overflow-y-auto bg-background border-border">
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

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Empresa
            </Label>
            <Select value={empresa} onValueChange={setEmpresa}>
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Casafruti">Casafruti</SelectItem>
                <SelectItem value="Extrafruti">Extrafruti</SelectItem>
                <SelectItem value="FoldBox">FoldBox</SelectItem>
                <SelectItem value="Shared Services">Shared Services</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Centro de resultado
            </Label>
            <Input
              value={centroResultado}
              onChange={(e) => setCentroResultado(e.target.value)}
              placeholder="Ex.: Suprimentos"
              className="mt-1"
            />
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
              Aprovador
            </Label>
            <Select value={aprovadorId} onValueChange={setAprovadorId}>
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Quem decide" />
              </SelectTrigger>
              <SelectContent>
                {usuarios.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name || u.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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

        {/* ---------------- VÍNCULOS ---------------- */}
        <div className="mt-4 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center gap-1.5 mb-2">
            <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Vínculo (opcional)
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
                  {projetos.map((p) => (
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
                  {tarefas.map((t) => (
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
                  {atas.map((a) => (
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
