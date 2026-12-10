import React, { useState, useEffect, useMemo } from 'react'
import pb from '@/lib/pocketbase/client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Search, Loader2, Check, Building2 } from 'lucide-react'

// ============================================================================
// CONVIDAR FORNECEDORES — Fase 2
// ============================================================================
//
// PEDIDO DO DONO (10/12/2026): "o cadastro de fornecedores deve buscar e
// listar os existentes no banco Sankhya Casafruti por meio da tabela TGFPAR".
//
// Esses 3.848 fornecedores já estão em `parceiros` (tipo = 'Fornecedor',
// origem_sankhya = 'sankhya'), sincronizados pelo hook e pelo cron das 01:00.
// Este modal NÃO cadastra fornecedor novo: ele SELECIONA do que já existe.
//
// O convite é INTERNO por decisão do dono: o time registra quem foi chamado e
// marca o envio. O portal externo para o fornecedor responder fica para depois.
//
// POR QUE BUSCA NO SERVIDOR E NÃO FILTRA LOCAL: são 3.848 registros. Trazer
// tudo para filtrar no navegador a cada abertura é lento e desnecessário —
// a busca vai como filtro do PocketBase, 40 por vez.
// ============================================================================

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  cotacaoId: string
  cotacaoNumero?: string
  cotacaoTitulo?: string
  jaConvidados: string[]
  onConcluido?: (quantidade: number) => void
}

export function ConvidarFornecedoresDialog({
  open,
  onOpenChange,
  cotacaoId,
  cotacaoNumero,
  cotacaoTitulo,
  jaConvidados,
  onConcluido,
}: Props) {
  const [busca, setBusca] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [fornecedores, setFornecedores] = useState<any[]>([])
  const [selecionados, setSelecionados] = useState<Record<string, any>>({})
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [marcarEnviado, setMarcarEnviado] = useState(true)

  const jaSet = useMemo(() => new Set(jaConvidados || []), [jaConvidados])

  // Busca com atraso de 350 ms: evita uma consulta por tecla digitada
  useEffect(() => {
    if (!open) return
    let ativo = true
    setCarregando(true)
    const t = setTimeout(async () => {
      try {
        const partes = ['tipo = "Fornecedor"', 'ativo = true']
        const termo = busca.trim()
        if (termo) {
          const esc = termo.replace(/"/g, '')
          partes.push('(nome ~ "' + esc + '" || documento ~ "' + esc + '")')
        }
        const lista = await pb.collection('parceiros').getList(1, 40, {
          filter: partes.join(' && '),
          sort: 'nome',
        })
        if (ativo) setFornecedores(lista.items as any[])
      } catch (e: any) {
        if (ativo) {
          setFornecedores([])
          setErro('Não foi possível buscar fornecedores: ' + String(e?.message || e).slice(0, 120))
        }
      } finally {
        if (ativo) setCarregando(false)
      }
    }, 350)
    return () => {
      ativo = false
      clearTimeout(t)
    }
  }, [busca, open])

  useEffect(() => {
    if (open) {
      setBusca('')
      setSelecionados({})
      setErro('')
    }
  }, [open])

  const alternar = (f: any) => {
    if (jaSet.has(f.id)) return
    setSelecionados((prev) => {
      const copia = { ...prev }
      if (copia[f.id]) delete copia[f.id]
      else copia[f.id] = f
      return copia
    })
  }

  const total = Object.keys(selecionados).length

  const confirmar = async () => {
    if (salvando || total === 0) return
    setSalvando(true)
    setErro('')
    try {
      const u = pb.authStore.record as any
      const agora = new Date().toISOString()
      let gravados = 0
      const ids = Object.keys(selecionados)

      for (const id of ids) {
        try {
          await pb.collection('cotacoes_fornecedores').create({
            cotacao_id: cotacaoId,
            parceiro_id: id,
            status_convite: marcarEnviado ? 'enviado' : 'convidado',
            enviado_em: marcarEnviado ? agora : null,
          })
          gravados++
        } catch (e: any) {
          // Índice único (cotacao_id, parceiro_id): já convidado não é erro
          const msg = String(e?.message || '')
          if (!/unique|constraint/i.test(msg)) {
            console.warn('[cotacoes] convite não gravado para ' + id, e)
          }
        }
      }

      // Trilha — registra o lote inteiro em um evento, não um por fornecedor
      try {
        const nomes = ids
          .map((i) => selecionados[i]?.nome || i)
          .slice(0, 8)
          .join(', ')
        await pb.collection('cotacoes_eventos').create({
          cotacao_id: cotacaoId,
          tipo: 'convite',
          descricao:
            gravados + ' fornecedor(es) convidado(s): ' + nomes + (ids.length > 8 ? ', ...' : ''),
          autor_id: u?.id || null,
          autor_nome: u?.name || u?.email || '',
          origem: 'web',
        })
      } catch (e) {
        console.warn('[cotacoes] trilha do convite não gravada:', e)
      }

      if (onConcluido) onConcluido(gravados)
      onOpenChange(false)
    } catch (e: any) {
      setErro('Não foi possível convidar: ' + String(e?.message || e).slice(0, 160))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[820px] max-h-[90vh] overflow-y-auto bg-background border-border">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            Convidar fornecedores
          </DialogTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            {cotacaoNumero ? cotacaoNumero + ' · ' : ''}
            {cotacaoTitulo || ''}
          </p>
        </DialogHeader>

        <div className="relative mt-1">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar fornecedor por nome ou CNPJ..."
            className="h-9 pl-8 text-xs"
          />
        </div>

        <div className="mt-2 max-h-[340px] overflow-y-auto rounded-lg border border-border divide-y divide-border">
          {carregando ? (
            <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" /> Buscando...
            </div>
          ) : fornecedores.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Nenhum fornecedor ativo encontrado.
            </div>
          ) : (
            fornecedores.map((f) => {
              const jaEsta = jaSet.has(f.id)
              const marcado = !!selecionados[f.id]
              return (
                <button
                  key={f.id}
                  type="button"
                  disabled={jaEsta}
                  onClick={() => alternar(f)}
                  className={
                    'w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ' +
                    (jaEsta
                      ? 'opacity-45 cursor-not-allowed bg-muted/40'
                      : marcado
                        ? 'bg-emerald-50/70 hover:bg-emerald-50'
                        : 'hover:bg-muted/40')
                  }
                >
                  <span
                    className={
                      'h-4 w-4 shrink-0 rounded border flex items-center justify-center ' +
                      (marcado
                        ? 'bg-[#1B5E20] border-[#1B5E20] text-white'
                        : 'border-border bg-background')
                    }
                  >
                    {marcado ? <Check className="h-3 w-3" /> : null}
                  </span>
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-semibold text-foreground truncate">
                      {f.nome}
                    </span>
                    <span className="block text-[10.5px] text-muted-foreground truncate">
                      {f.documento ? f.documento : 'sem CNPJ'}
                      {f.email ? ' · ' + f.email : ''}
                      {jaEsta ? ' · já convidado' : ''}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </div>

        <div className="mt-3 rounded-lg border border-border bg-muted/30 p-2.5">
          <label className="flex items-center gap-2 text-[12px] text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={marcarEnviado}
              onChange={(e) => setMarcarEnviado(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#1B5E20]"
            />
            Marcar como convite já enviado
          </label>
          <p className="text-[10.5px] text-muted-foreground mt-1 ml-5.5">
            O envio ao fornecedor é feito por e-mail por vocês. Aqui fica o registro de quem foi
            chamado.
          </p>
        </div>

        {erro ? (
          <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
            {erro}
          </div>
        ) : null}

        <div className="flex items-center justify-between mt-4">
          <span className="text-[11.5px] text-muted-foreground">
            {total > 0 ? total + ' selecionado(s)' : 'Nenhum selecionado'}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
              Cancelar
            </Button>
            <Button
              className="bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={confirmar}
              disabled={salvando || total === 0}
            >
              {salvando ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Convidando...
                </>
              ) : (
                'Convidar ' + (total > 0 ? total : '')
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
