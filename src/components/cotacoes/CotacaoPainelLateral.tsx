import React, { useEffect, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MessageSquare, History, Loader2, Send, Copy, Download, Paperclip, X } from 'lucide-react'

// ============================================================================
// PAINEL LATERAL DA COTAÇÃO — Mensagens × Histórico
// ============================================================================
//
// PEDIDO DO DONO (11/12/2026): "incluir na tela cotação sidebar à direita da
// tela para exibir/permitir mensagens e histórico iguais ao existente na tela
// de tarefas".
//
// REPLICA O PADRÃO DE TAREFAS (TarefaDetalheModal), sem reinventar:
//   · aba MENSAGENS: conversa (quem escreveu, quando, texto)
//   · aba HISTÓRICO: trilha de auditoria — somente leitura, com exportar
//   · cada aba mostra APENAS o seu conteúdo (não duplicam nada)
//
// COLEÇÕES:
//   · cotacoes_mensagens  — conversa (autor, texto, anexo opcional)
//   · cotacoes_eventos    — trilha já existente, gravada pelos hooks
//
// A distinção é a mesma de tarefas: mensagem é GENTE falando; evento é o
// SISTEMA registrando. Misturar os dois é o defeito que o dono já cobrou.
//
// @MENÇÃO (12/12/2026): digitar `@` abre a busca de contatos cadastrados para
// referenciar na mensagem. Fonte única: `GET /backend/v1/cotacoes/pessoas` —
// a mesma rota dos seletores de responsável/aprovador. Carrega uma vez e
// filtra em memória (são 3.874 parceiros; buscar por tecla seria 1 chamada
// por caractere).
// ============================================================================

interface Props {
  cotacaoId: string
  cotacaoNumero?: string
  /** eventos da trilha já carregados pela página (evita segunda consulta) */
  eventos?: any[]
  /** força recarregar as mensagens quando algo muda na cotação */
  recarregarToken?: number
}

interface Mensagem {
  id: string
  autor: string
  autor_email?: string
  texto: string
  anexo?: string
  created: string
}

function iniciaisDe(nome: string): string {
  return String(nome || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
}

function stamp(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso.replace(' ', 'T'))
  if (isNaN(d.getTime())) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  )
}

export function CotacaoPainelLateral({
  cotacaoId,
  cotacaoNumero,
  eventos = [],
  recarregarToken = 0,
}: Props) {
  const [aba, setAba] = useState<'mensagens' | 'historico'>('mensagens')
  const [mensagens, setMensagens] = useState<Mensagem[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [arquivo, setArquivo] = useState<File | null>(null)

  // ---- autocomplete de @menção ----
  const [pessoas, setPessoas] = useState<any[]>([])
  const [mostrarMencoes, setMostrarMencoes] = useState(false)
  const [buscaMencao, setBuscaMencao] = useState('')
  const [indiceMencao, setIndiceMencao] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const fimRef = useRef<HTMLDivElement | null>(null)

  const carregar = async () => {
    if (!cotacaoId) return
    setCarregando(true)
    try {
      // ORDENAÇÃO À PROVA DE ESQUEMA (11/12/2026):
      // a coleção nasceu sem os autodate `created`/`updated` (migração 0204),
      // então `sort: 'created'` devolvia 400 e o rodapé mostrava
      // "Something went wrong..." sem dizer o motivo. A 0215 criou os campos,
      // mas o código não deve depender de um campo que pode faltar numa base
      // antiga: tenta ordenar e, se recusar, lê sem sort e ordena no cliente.
      let r: any[] = []
      try {
        r = (await pb.collection('cotacoes_mensagens').getFullList({
          filter: 'cotacao_id = "' + cotacaoId + '"',
          sort: 'created',
        })) as any[]
      } catch (eOrdenacao: any) {
        const msg = String(eOrdenacao?.message || eOrdenacao || '')
        console.warn('[cotacoes] mensagens sem sort=created: ' + msg.slice(0, 120))
        r = (await pb.collection('cotacoes_mensagens').getFullList({
          filter: 'cotacao_id = "' + cotacaoId + '"',
        })) as any[]
        r.sort((a: any, b: any) => String(a.created || '').localeCompare(String(b.created || '')))
      }
      setMensagens(r)
      setErro('')
    } catch (e: any) {
      setMensagens([])
      // O dono viu "Something went wrong while processing your request." — texto
      // genérico do servidor. Aqui mostramos o status e a mensagem real.
      const status = Number(e?.status || e?.response?.code || 0)
      const detalhe = String(e?.response?.message || e?.message || e || '').slice(0, 160)
      setErro(
        'Não foi possível carregar as mensagens' +
          (status ? ' (' + status + ')' : '') +
          (detalhe ? ': ' + detalhe : '.'),
      )
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (aba === 'mensagens') void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cotacaoId, aba, recarregarToken])

  useEffect(() => {
    if (fimRef.current) fimRef.current.scrollIntoView({ block: 'end' })
  }, [mensagens.length])

  // ==========================================================================
  // @MENÇÃO — busca de contatos na conversa
  // ==========================================================================
  //
  // COMO FUNCIONA: ao digitar `@`, abre a lista com os contatos do portal +
  // parceiros. Continuar digitando filtra por nome/e-mail. Enter, Tab ou clique
  // insere `@Nome` no texto e fecha a lista.
  // ==========================================================================
  const carregarPessoas = async () => {
    if (pessoas.length > 0) return
    try {
      const resp: any = await pb.send('/backend/v1/cotacoes/pessoas', { method: 'GET' })
      const lista: any[] = []
      for (const u of resp?.usuarios || []) {
        if (u.ativo === false) continue
        lista.push({
          chave: 'u:' + u.id,
          nome: u.nome_limpo || u.nome || u.email,
          email: u.email || '',
          tipo: 'Usuário',
        })
      }
      for (const p of resp?.parceiros || []) {
        lista.push({
          chave: 'p:' + p.id,
          nome: p.nome_limpo || p.nome || '',
          email: p.email || '',
          tipo: p.tipo || 'Parceiro',
        })
      }
      // alfabética, sem vazios e sem repetir o mesmo e-mail
      const vistos: Record<string, boolean> = {}
      const limpa = lista
        .filter((x) => String(x.nome || '').trim().length > 0)
        .filter((x) => {
          const k = String(x.email || x.nome).toLowerCase()
          if (vistos[k]) return false
          vistos[k] = true
          return true
        })
        .sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR'))
      setPessoas(limpa)
    } catch (_e) {
      // Sem pessoas o campo continua funcionando; só não sugere ninguém.
      setPessoas([])
    }
  }

  /** Descobre se o cursor está logo depois de um `@` e o que já foi digitado. */
  const avaliarMencao = (valor: string, pos: number) => {
    const antes = valor.slice(0, pos)
    const m = antes.match(/@([^@\s]*)$/)
    if (!m) {
      setMostrarMencoes(false)
      setBuscaMencao('')
      return
    }
    const termo = m[1]
    // `@` sozinho ou até 20 caracteres: enquanto não houver espaço, é menção
    if (termo.length > 20) {
      setMostrarMencoes(false)
      return
    }
    setBuscaMencao(termo)
    setIndiceMencao(0)
    setMostrarMencoes(true)
    void carregarPessoas()
  }

  /** Aplica o filtro da menção sobre a lista já carregada. */
  const filtrarMencoes = (termo: string) => {
    const norm = (s: string) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    const t = norm(termo).trim()
    if (!t) return pessoas.slice(0, 8)
    return pessoas
      .filter((p) => norm(p.nome).indexOf(t) >= 0 || norm(p.email).indexOf(t) >= 0)
      .slice(0, 8)
  }

  /** Insere `@Nome` no lugar do trecho que estava sendo digitado. */
  const aplicarMencao = (pessoa: any) => {
    const el = inputRef.current
    const pos = el && typeof el.selectionStart === 'number' ? el.selectionStart : texto.length
    const antes = texto.slice(0, pos)
    const depois = texto.slice(pos)
    const m = antes.match(/@([^@\s]*)$/)
    if (!m) return
    const inicio = pos - m[0].length
    const nome = String(pessoa.nome || '').trim()
    const novo = texto.slice(0, inicio) + '@' + nome + ' ' + depois
    setTexto(novo)
    setMostrarMencoes(false)
    setBuscaMencao('')
    const novaPos = inicio + nome.length + 2
    setTimeout(() => {
      const e2 = inputRef.current
      if (e2) {
        e2.focus()
        try {
          e2.setSelectionRange(novaPos, novaPos)
        } catch (_) {
          /* navegador sem setSelectionRange: o cursor fica no fim, sem quebrar */
        }
      }
    }, 0)
  }

  const enviar = async () => {
    const t = texto.trim()
    if ((!t && !arquivo) || enviando) return
    setEnviando(true)
    try {
      const u = pb.authStore.record as any
      const dados: any = {
        cotacao_id: cotacaoId,
        autor: u?.name || u?.email || 'Sistema',
        autor_email: u?.email || '',
        autor_id: u?.id || '',
        texto: t,
      }
      let reg: any
      if (arquivo) {
        const fd = new FormData()
        for (const k of Object.keys(dados)) fd.append(k, String(dados[k] ?? ''))
        fd.append('anexo', arquivo)
        reg = await pb.collection('cotacoes_mensagens').create(fd)
      } else {
        reg = await pb.collection('cotacoes_mensagens').create(dados)
      }
      setMensagens((prev) => [...prev, reg])
      setTexto('')
      setArquivo(null)
      setMostrarMencoes(false)
    } catch (e: any) {
      setErro('Não foi possível enviar: ' + String(e?.message || e).slice(0, 100))
    } finally {
      setEnviando(false)
    }
  }

  const copiarTrilha = async () => {
    const txt = eventos
      .map((ev: any) => {
        const quem = ev.autor_nome || 'Sistema'
        return '[' + stamp(ev.created) + '] ' + quem + ' — ' + (ev.descricao || ev.tipo)
      })
      .join('\n')
    try {
      await navigator.clipboard.writeText(txt)
    } catch (_) {
      /* clipboard bloqueado: silêncio, o botão CSV cobre */
    }
  }

  const baixarTrilhaCsv = () => {
    const cab = ['Data', 'Autor', 'Area', 'Tipo', 'Descricao']
    const linhas = eventos.map((ev: any) => [
      stamp(ev.created),
      ev.autor_nome || 'Sistema',
      ev.autor_area || '',
      ev.tipo || '',
      ev.descricao || '',
    ])
    const csv = [cab, ...linhas]
      .map((r) => r.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(';'))
      .join('\n')
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'cotacao-' + (cotacaoNumero || cotacaoId) + '-historico.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const listaMencoes = mostrarMencoes ? filtrarMencoes(buscaMencao) : []

  return (
    <aside className="rounded-xl border border-border bg-card flex flex-col h-[calc(100vh-190px)] min-h-[520px] sticky top-4">
      {/* ---------------- ABAS ---------------- */}
      <div className="flex shrink-0 border-b border-border" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'mensagens'}
          onClick={() => setAba('mensagens')}
          className={
            'flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] transition-colors ' +
            (aba === 'mensagens'
              ? 'text-[#0F4C3A] font-bold border-b-[3px] border-[#0F4C3A]'
              : 'text-muted-foreground font-normal border-b-[3px] border-transparent')
          }
          style={{ minHeight: 44 }}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Mensagens · {mensagens.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'historico'}
          onClick={() => setAba('historico')}
          className={
            'flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] transition-colors ' +
            (aba === 'historico'
              ? 'text-[#0F4C3A] font-bold border-b-[3px] border-[#0F4C3A]'
              : 'text-muted-foreground font-normal border-b-[3px] border-transparent')
          }
          style={{ minHeight: 44 }}
        >
          <History className="h-3.5 w-3.5" />
          <span>Histórico</span>
        </button>
      </div>

      {/* ---------------- ABA MENSAGENS ---------------- */}
      {aba === 'mensagens' && (
        <>
          <div className="flex-1 overflow-y-auto px-3 py-2.5 min-h-0">
            {carregando ? (
              <p className="text-[10px] py-6 text-center text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin inline mr-1" />
                carregando mensagens…
              </p>
            ) : mensagens.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <MessageSquare className="h-5 w-5 mb-2 text-muted-foreground/40" />
                <p className="text-[11px] font-medium text-muted-foreground">Nenhuma mensagem</p>
                <p className="text-[9.5px] mt-0.5 px-4 text-muted-foreground/70">
                  Use o campo abaixo para conversar sobre esta cotação.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {mensagens.map((m) => (
                  <li key={m.id} className="flex gap-1.5">
                    <span className="h-6 w-6 rounded-full bg-[#1B5E20]/10 text-[#1B5E20] flex items-center justify-center text-[9px] font-bold shrink-0 mt-0.5">
                      {iniciaisDe(m.autor)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[10.5px] font-semibold text-foreground truncate">
                          {m.autor}
                        </span>
                        <span className="text-[9px] text-muted-foreground/70 tabular-nums shrink-0 ml-auto">
                          {stamp(m.created)}
                        </span>
                      </div>
                      {m.texto ? (
                        <p className="text-[11px] leading-snug text-foreground mt-0.5 whitespace-pre-wrap break-words">
                          {m.texto}
                        </p>
                      ) : null}
                      {m.anexo ? (
                        <a
                          href={pb.files.getURL(m as any, m.anexo)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] text-[#1B5E20] hover:underline mt-1"
                        >
                          <Paperclip className="h-2.5 w-2.5" /> anexo
                        </a>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div ref={fimRef} />
          </div>

          {erro ? <p className="px-3 pb-1 text-[10px] text-red-600 shrink-0">{erro}</p> : null}

          <div className="shrink-0 border-t border-border p-2">
            {arquivo ? (
              <div className="flex items-center gap-1 mb-1.5 rounded border border-border bg-muted/40 px-1.5 py-1">
                <Paperclip className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                <span className="text-[10px] truncate flex-1">{arquivo.name}</span>
                <button
                  type="button"
                  onClick={() => setArquivo(null)}
                  className="text-muted-foreground hover:text-red-600 shrink-0"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ) : null}

            {/* lista de @menções — sobe acima do campo, nunca cobre a conversa */}
            {listaMencoes.length > 0 ? (
              <div className="mb-1.5 max-h-[168px] overflow-y-auto rounded-md border border-border bg-popover shadow-md">
                <div className="px-2 py-1 text-[9px] uppercase tracking-wide text-muted-foreground border-b border-border">
                  Mencionar contato
                </div>
                {listaMencoes.map((p, i) => (
                  <button
                    key={p.chave}
                    type="button"
                    onMouseDown={(ev) => {
                      ev.preventDefault()
                      aplicarMencao(p)
                    }}
                    className={
                      'w-full text-left px-2 py-1 flex items-center gap-1.5 ' +
                      (i === indiceMencao ? 'bg-[#1B5E20]/10' : 'hover:bg-muted/60')
                    }
                  >
                    <span className="h-4 w-4 rounded-full bg-[#1B5E20]/10 text-[#1B5E20] flex items-center justify-center text-[8px] font-bold shrink-0">
                      {iniciaisDe(p.nome)}
                    </span>
                    <span className="text-[11px] font-medium truncate flex-1">{p.nome}</span>
                    <span className="text-[9px] text-muted-foreground shrink-0">{p.tipo}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex items-center gap-1">
              <label
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded border border-border cursor-pointer hover:bg-muted/50"
                title="Anexar arquivo"
              >
                <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files && e.target.files[0]
                    if (f) setArquivo(f)
                    e.target.value = ''
                  }}
                />
              </label>
              <Input
                ref={inputRef}
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value)
                  avaliarMencao(e.target.value, e.target.selectionStart || 0)
                }}
                onKeyDown={(e) => {
                  if (listaMencoes.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      setIndiceMencao((i) => (i + 1) % listaMencoes.length)
                      return
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      setIndiceMencao((i) => (i - 1 + listaMencoes.length) % listaMencoes.length)
                      return
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault()
                      aplicarMencao(listaMencoes[Math.min(indiceMencao, listaMencoes.length - 1)])
                      return
                    }
                  }
                  if (e.key === 'Escape' && mostrarMencoes) {
                    e.preventDefault()
                    setMostrarMencoes(false)
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void enviar()
                  }
                }}
                onBlur={() => {
                  // pequeno atraso: o clique na lista precisa acontecer antes
                  setTimeout(() => setMostrarMencoes(false), 150)
                }}
                placeholder="Escreva uma mensagem... use @ para mencionar"
                className="h-8 text-[11.5px] flex-1"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => void enviar()}
                disabled={enviando || (!texto.trim() && !arquivo)}
                className="h-8 w-8 p-0 shrink-0 bg-[#1B5E20] hover:bg-[#164a19] text-white"
              >
                {enviando ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
          </div>
        </>
      )}

      {/* ---------------- ABA HISTÓRICO ---------------- */}
      {aba === 'historico' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3 py-2 shrink-0 border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[8.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Trilha de auditoria
              </p>
              <span className="text-[9px] tabular-nums shrink-0 text-muted-foreground">
                {eventos.length} evento{eventos.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[9px] mt-0.5 text-muted-foreground/70">
              Registro automático, somente leitura.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-2 min-h-0">
            {eventos.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <History className="h-5 w-5 mb-2 text-muted-foreground/30" />
                <p className="text-[11px] font-medium text-muted-foreground">Sem eventos ainda</p>
                <p className="text-[9.5px] mt-0.5 px-4 text-muted-foreground/70">
                  Cada alteração na cotação passa a ser registrada aqui automaticamente.
                </p>
              </div>
            ) : (
              <ol className="relative">
                {eventos.map((ev: any, i: number) => {
                  const CORES: Record<string, { bg: string; borda: string }> = {
                    criacao: { bg: '#1C1B1A', borda: '#1C1B1A' },
                    aprovacao: { bg: '#1E6B28', borda: '#1E6B28' },
                    reprovacao: { bg: '#C92A2A', borda: '#C92A2A' },
                    cancelamento: { bg: '#C92A2A', borda: '#C92A2A' },
                    solicitacao_alteracao: { bg: '#C08A2E', borda: '#C08A2E' },
                    envio_aprovacao: { bg: '#FFFFFF', borda: '#C08A2E' },
                    convite: { bg: '#FFFFFF', borda: '#C9C5BD' },
                    proposta_recebida: { bg: '#FFFFFF', borda: '#7F9A85' },
                    proposta_selecionada: { bg: '#1E6B28', borda: '#1E6B28' },
                    conclusao: { bg: '#1E6B28', borda: '#1E6B28' },
                  }
                  const c = CORES[ev.tipo] || { bg: '#FFFFFF', borda: '#C9C5BD' }
                  const ini = iniciaisDe(ev.autor_nome || '?')
                  return (
                    <li key={ev.id || i} className="relative pl-6 pb-2.5">
                      {i < eventos.length - 1 && (
                        <span
                          className="absolute left-[5px] top-3 bottom-0 w-px bg-border"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full"
                        style={{ background: c.bg, border: '2px solid ' + c.borda }}
                        aria-hidden="true"
                      />
                      <p className="text-[9px] tabular-nums text-muted-foreground/70">
                        {stamp(ev.created)}
                      </p>
                      <p className="text-[10.5px] leading-snug mt-0.5 text-foreground">
                        {ev.descricao || ev.tipo}
                      </p>
                      <p className="flex items-center gap-1 mt-0.5">
                        <span className="text-[8px] font-bold px-1 py-0.5 rounded shrink-0 bg-muted text-muted-foreground">
                          {ini || '?'}
                        </span>
                        <span className="text-[9px] truncate text-muted-foreground">
                          {ev.autor_nome || 'Sistema'}
                          {ev.autor_area ? ' · ' + ev.autor_area : ''}
                        </span>
                        <span className="text-[8.5px] ml-auto shrink-0 text-muted-foreground/70">
                          {ev.origem || 'web'}
                        </span>
                      </p>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>

          <div className="px-3 py-2 shrink-0 border-t border-border">
            <p className="text-[8.5px] font-semibold uppercase tracking-wider mb-1 text-muted-foreground">
              Exportar
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copiarTrilha()}
                className="text-[10px] font-medium px-2 py-1 rounded border border-border text-foreground hover:bg-muted/50 inline-flex items-center gap-1"
                style={{ minHeight: 28 }}
              >
                <Copy className="h-2.5 w-2.5" /> Copiar
              </button>
              <button
                type="button"
                onClick={baixarTrilhaCsv}
                className="text-[10px] font-medium px-2 py-1 rounded border border-border text-foreground hover:bg-muted/50 inline-flex items-center gap-1"
                style={{ minHeight: 28 }}
              >
                <Download className="h-2.5 w-2.5" /> Baixar CSV
              </button>
            </div>
            <p className="text-[8.5px] mt-1 text-muted-foreground/70">
              Últimos 365 dias · imutável
            </p>
          </div>
        </div>
      )}
    </aside>
  )
}
