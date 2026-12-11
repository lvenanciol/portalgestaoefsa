import React, { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SeletorEmpresaCentro } from '@/components/cotacoes/SeletorEmpresaCentro'
import { Link2, FileText, Clock, X, Loader2 } from 'lucide-react'

// ============================================================================
// EDIÇÃO DE RESUMO / APROVAÇÃO / VÍNCULOS DA COTAÇÃO (11/12/2026)
// ============================================================================
//
// PEDIDO DO DONO (item 1): "Ao editar a tela de cotações não ESTÁ permitindo
// editar todos os campos, exemplo: caixa RESUMO, APROVAÇÃO, Vínculos..."
// E (item 3): "Alinhar horizontalmente campos empresa, centro de resultado...
// que estão desalinhados."
//
// COMO FICOU:
//   · LINHA 1 (largura toda): Empresa | Centro de resultado | Prazo resposta |
//     Data de necessidade — quatro células de MESMA altura, com rótulo de
//     altura FIXA (11px). Era o rótulo do centro quebrando em duas linhas por
//     causa da etiqueta "Sankhya Extrafruti" que empurrava o campo para baixo.
//   · ABAIXO, TRÊS COLUNAS: Resumo | Aprovação | Vínculos, cada uma com os
//     seus campos editáveis (valor estimado, prioridade, responsável,
//     parceiros, aprovadores, prazo de aprovação, projeto, tarefa e ata).
//
// O botão Salvar é UM só, na barra do topo: grava tudo numa chamada.
// Vínculos vêm de `GET /backend/v1/cotacoes/vinculos`, que só lista o que é
// das pessoas envolvidas — sem ninguém escolhido a lista fica vazia de
// propósito (regra do dono de 11/12).
// ============================================================================

interface Opcao {
  id: string
  nome: string
  nome_limpo?: string
  email?: string
  tipo?: string
}

interface Props {
  cotacao: any
  form: any
  setForm: (f: any) => void
}

// Rótulo e controle com medidas FIXAS: é isso que mantém a linha alinhada.
const ROTULO =
  'block text-[9px] leading-[11px] h-[11px] uppercase tracking-wide text-muted-foreground truncate'
const ROTULO_ICONE =
  'flex items-center gap-1 text-[9px] leading-[11px] h-[11px] uppercase tracking-wide text-muted-foreground'
const CAMPO = 'h-8 text-[12px] mt-1'
const CAIXA = 'rounded-xl border border-[#1B5E20]/40 bg-card p-3 space-y-2'

export function CotacaoDadosEdicao({ cotacao, form, setForm }: Props) {
  const [usuarios, setUsuarios] = useState<Opcao[]>([])
  const [parceiros, setParceiros] = useState<Opcao[]>([])
  const [vinculos, setVinculos] = useState<{ projetos: any[]; tarefas: any[]; atas: any[] }>({
    projetos: [],
    tarefas: [],
    atas: [],
  })
  const [carregandoPessoas, setCarregandoPessoas] = useState(true)
  const [motivoVinculo, setMotivoVinculo] = useState('')

  const aprovadorIds: string[] = Array.isArray(form.aprovador_ids) ? form.aprovador_ids : []
  const parceiroIds: string[] = Array.isArray(form.parceiros) ? form.parceiros : []

  useEffect(() => {
    let ativo = true
    ;(async () => {
      try {
        const r: any = await pb.send('/backend/v1/cotacoes/pessoas', { method: 'GET' })
        if (!ativo) return
        setUsuarios((r && r.usuarios) || [])
        setParceiros((r && r.parceiros) || [])
      } catch (_e) {
        if (ativo) {
          setUsuarios([])
          setParceiros([])
        }
      } finally {
        if (ativo) setCarregandoPessoas(false)
      }
    })()
    return () => {
      ativo = false
    }
  }, [])

  const chavePessoas =
    [...aprovadorIds, ...parceiroIds].join(',') + '|' + String(form.responsavel || '')
  useEffect(() => {
    let ativo = true
    ;(async () => {
      try {
        const qs =
          '?pessoas=' +
          encodeURIComponent([...aprovadorIds, ...parceiroIds].filter(Boolean).join(',')) +
          '&responsavel=' +
          encodeURIComponent(form.responsavel || '')
        const r: any = await pb.send('/backend/v1/cotacoes/vinculos' + qs, { method: 'GET' })
        if (!ativo) return
        setVinculos({
          projetos: (r && r.projetos) || [],
          tarefas: (r && r.tarefas) || [],
          atas: (r && r.atas) || [],
        })
        setMotivoVinculo(String((r && r.motivo) || ''))
      } catch (_e) {
        if (ativo) setVinculos({ projetos: [], tarefas: [], atas: [] })
      }
    })()
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chavePessoas])

  const nomeDe = (id: string) =>
    (usuarios.filter((u) => u.id === id)[0] || ({} as Opcao)).nome || id

  // O valor gravado entra na lista mesmo que a rota não o devolva (vínculo
  // antigo, pessoa que saiu do time): nada "desaparece" ao abrir a edição.
  const projetos = useMemo(() => {
    const l = vinculos.projetos.slice()
    if (form.projeto_id && !l.some((p: any) => p.id === form.projeto_id)) {
      l.unshift({
        id: form.projeto_id,
        nome: cotacao?.expand?.projeto_id?.nome || form.projeto_id,
      })
    }
    return l
  }, [vinculos.projetos, form.projeto_id, cotacao])

  const tarefas = useMemo(() => {
    const l = vinculos.tarefas.slice()
    if (form.tarefa_id && !l.some((t: any) => t.id === form.tarefa_id)) {
      l.unshift({
        id: form.tarefa_id,
        titulo: cotacao?.expand?.tarefa_id?.titulo || form.tarefa_id,
      })
    }
    return l
  }, [vinculos.tarefas, form.tarefa_id, cotacao])

  const atas = useMemo(() => {
    const l = vinculos.atas.slice()
    if (form.ata_id && !l.some((a: any) => a.id === form.ata_id)) {
      l.unshift({ id: form.ata_id, titulo: cotacao?.expand?.ata_id?.titulo || form.ata_id })
    }
    return l
  }, [vinculos.atas, form.ata_id, cotacao])

  return (
    <div className="rounded-xl border border-[#1B5E20]/30 bg-muted/20 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wide text-[#1B5E20]">
          Editando a cotação
        </span>
        <span className="text-[10px] text-muted-foreground">
          — altere e clique em Salvar (na barra do topo) para gravar tudo de uma vez.
        </span>
      </div>

      {/* ---------- LINHA 1: os quatro campos que estavam desalinhados ---------- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-start">
        <SeletorEmpresaCentro
          empresa={form.empresa || ''}
          centro={form.centro_resultado || ''}
          centroCodigo={form.centro_resultado_codigo || ''}
          onChange={(v) =>
            setForm({
              ...form,
              empresa: v.empresa,
              centro_resultado: v.centro,
              centro_resultado_codigo: v.centroCodigo,
            })
          }
          compacto={false}
        />

        <div className="min-w-0">
          <label className={ROTULO}>Prazo resposta</label>
          <Input
            type="date"
            value={form.prazo_resposta || ''}
            onChange={(e) => setForm({ ...form, prazo_resposta: e.target.value })}
            className={CAMPO}
          />
        </div>

        <div className="min-w-0">
          <label className={ROTULO}>Data de necessidade</label>
          <Input
            type="date"
            value={form.data_necessidade || ''}
            onChange={(e) => setForm({ ...form, data_necessidade: e.target.value })}
            className={CAMPO}
          />
        </div>
      </div>

      {/* ---------- TRÊS CAIXAS ---------- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
        {/* RESUMO */}
        <div className={CAIXA}>
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Resumo
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Valor estimado (R$)</label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.valor_estimado ?? ''}
              onChange={(e) => setForm({ ...form, valor_estimado: e.target.value })}
              placeholder="0,00"
              className={CAMPO}
            />
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Prioridade</label>
            <Select
              value={form.prioridade || 'Normal'}
              onValueChange={(v) => setForm({ ...form, prioridade: v })}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Baixa">Baixa</SelectItem>
                <SelectItem value="Normal">Normal</SelectItem>
                <SelectItem value="Alta">Alta</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Responsável</label>
            <Select
              value={form.responsavel || ' '}
              onValueChange={(v) => setForm({ ...form, responsavel: v === ' ' ? '' : v })}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue placeholder="Quem conduz" />
              </SelectTrigger>
              <SelectContent className="max-h-[280px]">
                <SelectItem value=" ">
                  <span className="text-muted-foreground">Nenhum</span>
                </SelectItem>
                {usuarios.map((u) => (
                  <SelectItem key={u.id} value={u.nome_limpo || u.nome}>
                    {u.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Parceiros / contatos</label>
            <Select
              value=""
              onValueChange={(v) => {
                if (!v || parceiroIds.indexOf(v) >= 0) return
                setForm({ ...form, parceiros: [...parceiroIds, v] })
              }}
            >
              <SelectTrigger className={CAMPO}>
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
                        onClick={() =>
                          setForm({ ...form, parceiros: parceiroIds.filter((x) => x !== id) })
                        }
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
        </div>

        {/* APROVAÇÃO */}
        <div className={CAIXA}>
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Aprovação
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Aprovador(es)</label>
            <Select
              value=""
              onValueChange={(v) => {
                if (!v || aprovadorIds.indexOf(v) >= 0) return
                setForm({ ...form, aprovador_ids: [...aprovadorIds, v] })
              }}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue
                  placeholder={carregandoPessoas ? 'Carregando pessoas...' : 'Quem decide'}
                />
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
                      onClick={() =>
                        setForm({ ...form, aprovador_ids: aprovadorIds.filter((x) => x !== id) })
                      }
                      className="text-muted-foreground hover:text-red-600"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-[10px] text-muted-foreground">Nenhum aprovador definido.</p>
            )}
          </div>

          <div className="min-w-0">
            <label className={ROTULO}>Prazo de aprovação</label>
            <Input
              type="date"
              value={form.prazo_aprovacao || ''}
              onChange={(e) => setForm({ ...form, prazo_aprovacao: e.target.value })}
              className={CAMPO}
            />
          </div>
        </div>

        {/* VÍNCULOS */}
        <div className={CAIXA}>
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Vínculos
          </div>

          <div className="min-w-0">
            <label className={ROTULO_ICONE}>
              <Link2 className="h-2.5 w-2.5 shrink-0" /> Projeto
            </label>
            <Select
              value={form.projeto_id || ' '}
              onValueChange={(v) => setForm({ ...form, projeto_id: v === ' ' ? '' : v })}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue placeholder="Nenhum" />
              </SelectTrigger>
              <SelectContent className="max-h-[260px]">
                <SelectItem value=" ">Nenhum</SelectItem>
                {projetos.map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                    {p.empresa ? ' · ' + p.empresa : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <label className={ROTULO_ICONE}>
              <FileText className="h-2.5 w-2.5 shrink-0" /> Tarefa
            </label>
            <Select
              value={form.tarefa_id || ' '}
              onValueChange={(v) => setForm({ ...form, tarefa_id: v === ' ' ? '' : v })}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue placeholder="Nenhuma" />
              </SelectTrigger>
              <SelectContent className="max-h-[260px]">
                <SelectItem value=" ">Nenhuma</SelectItem>
                {tarefas.map((t: any) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.titulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <label className={ROTULO_ICONE}>
              <Clock className="h-2.5 w-2.5 shrink-0" /> Ata
            </label>
            <Select
              value={form.ata_id || ' '}
              onValueChange={(v) => setForm({ ...form, ata_id: v === ' ' ? '' : v })}
            >
              <SelectTrigger className={CAMPO}>
                <SelectValue placeholder="Nenhuma" />
              </SelectTrigger>
              <SelectContent className="max-h-[260px]">
                <SelectItem value=" ">Nenhuma</SelectItem>
                {atas.map((a: any) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.titulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {projetos.length + tarefas.length + atas.length === 0 ? (
            <p className="text-[10px] text-muted-foreground flex items-start gap-1">
              {carregandoPessoas ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin mt-0.5 shrink-0" /> carregando…
                </>
              ) : (
                motivoVinculo ||
                'Escolha responsável, parceiro ou aprovador para listar os vínculos possíveis.'
              )}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
