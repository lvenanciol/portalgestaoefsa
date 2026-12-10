import React, { useState, useEffect } from 'react'
import pb from '@/lib/pocketbase/client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Loader2 } from 'lucide-react'

// ============================================================================
// REGISTRAR PROPOSTA — Fase 2
// ============================================================================
//
// O fornecedor responde por e-mail; alguém do time registra aqui o preço.
//
// VERSÃO: se o mesmo fornecedor já tem proposta nesta cotação, a nova entra
// como `versao = anterior + 1`. É o que permite "solicitar alteração" (Fase 4)
// sem destruir o histórico de negociação — a v1 continua registrada.
//
// O índice único `(cotacao_id, parceiro_id, versao)` impede duplicar versão.
//
// PREÇO POR ITEM: o total é calculado dos itens, não digitado. Digitar total
// solto é o caminho clássico para o comparativo divergir da soma.
// ============================================================================

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  cotacaoId: string
  parceiroId: string
  parceiroNome: string
  itensCotacao: any[] // cotacoes_itens da cotação
  onConcluido?: () => void
}

export function RegistrarPropostaDialog({
  open,
  onOpenChange,
  cotacaoId,
  parceiroId,
  parceiroNome,
  itensCotacao,
  onConcluido,
}: Props) {
  const [versao, setVersao] = useState(1)
  const [precos, setPrecos] = useState<Record<string, string>>({})
  const [prazoEntrega, setPrazoEntrega] = useState('')
  const [condicao, setCondicao] = useState('')
  const [validade, setValidade] = useState('')
  const [freteIncluso, setFreteIncluso] = useState(true)
  const [valorFrete, setValorFrete] = useState('')
  const [marca, setMarca] = useState('')
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!open) return
    setPrecos({})
    setPrazoEntrega('')
    setCondicao('')
    setValidade('')
    setFreteIncluso(true)
    setValorFrete('')
    setMarca('')
    setObs('')
    setErro('')
    // Próxima versão deste fornecedor nesta cotação
    ;(async () => {
      try {
        const existentes = await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + cotacaoId + '" && parceiro_id = "' + parceiroId + '"',
          sort: '-versao',
          fields: 'versao',
        })
        const maior = (existentes as any[]).reduce((m, x) => Math.max(m, Number(x.versao) || 0), 0)
        setVersao(maior + 1)
      } catch (_v) {
        setVersao(1)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cotacaoId, parceiroId])

  const total = itensCotacao.reduce((s, it) => {
    const q = Number(it.quantidade) || 0
    const v = Number(precos[it.id]) || 0
    return s + q * v
  }, 0)

  const preenchidos = itensCotacao.filter((it) => Number(precos[it.id]) > 0).length

  const salvar = async () => {
    if (salvando) return
    setErro('')
    if (preenchidos === 0) {
      setErro('Informe o preço de pelo menos um item.')
      return
    }
    setSalvando(true)
    try {
      const u = pb.authStore.record as any
      const agora = new Date().toISOString()

      const proposta = await pb.collection('cotacoes_propostas').create({
        cotacao_id: cotacaoId,
        parceiro_id: parceiroId,
        versao: versao,
        status: 'recebida',
        valor_total: total,
        prazo_entrega_dias: Number(prazoEntrega) || 0,
        condicao_pagamento: condicao,
        validade_proposta: validade || null,
        frete_incluso: freteIncluso,
        valor_frete: Number(valorFrete) || 0,
        observacoes_fornecedor:
          obs || marca ? (obs + (marca ? ' Marca: ' + marca : '')).trim() : '',
        recebido_por: u?.id || null,
        recebido_em: agora,
      })

      // Itens da proposta: um por item da cotação que tenha preço
      for (const it of itensCotacao) {
        const v = Number(precos[it.id]) || 0
        if (!v) continue
        try {
          await pb.collection('cotacoes_propostas_itens').create({
            proposta_id: proposta.id,
            cotacao_item_id: it.id,
            valor_unitario: v,
            quantidade_ofertada: Number(it.quantidade) || 0,
            marca_fabricante: marca || '',
          })
        } catch (eIt) {
          console.warn('[cotacoes] item da proposta não gravado', eIt)
        }
      }

      // Trilha
      try {
        await pb.collection('cotacoes_eventos').create({
          cotacao_id: cotacaoId,
          tipo: 'proposta_recebida',
          descricao:
            'Proposta v' +
            versao +
            ' de ' +
            parceiroNome +
            ' — ' +
            total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          valor_novo: JSON.stringify({ versao: versao, valor_total: total }),
          autor_id: u?.id || null,
          autor_nome: u?.name || u?.email || '',
          origem: 'web',
        })
      } catch (e) {
        console.warn('[cotacoes] trilha da proposta não gravada:', e)
      }

      // A cotação sai de "aberta" para "em_analise" na primeira proposta
      try {
        const cot = await pb.collection('cotacoes').getOne(cotacaoId)
        if (String(cot.status) === 'aberta') {
          await pb.collection('cotacoes').update(cotacaoId, { status: 'em_analise' })
        }
      } catch (_s) {
        /* status é conveniência aqui; não impede o registro da proposta */
      }

      if (onConcluido) onConcluido()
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
      setErro(detalhe || e?.message || 'Não foi possível registrar a proposta.')
    } finally {
      setSalvando(false)
    }
  }

  const fmt = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

  return (
    <Dialog open={open} onOpenChange={(v) => (!salvando ? onOpenChange(v) : null)}>
      <DialogContent className="max-w-[880px] max-h-[92vh] overflow-y-auto bg-background border-border">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-xl font-bold text-foreground">
                Registrar proposta
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">{parceiroNome}</p>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-1 rounded border border-border shrink-0">
              v{versao}
            </span>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div>
            <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
              Prazo entrega (dias)
            </Label>
            <Input
              type="number"
              min={0}
              value={prazoEntrega}
              onChange={(e) => setPrazoEntrega(e.target.value)}
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div>
            <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
              Condição pagto
            </Label>
            <Input
              value={condicao}
              onChange={(e) => setCondicao(e.target.value)}
              placeholder="30/60 dias"
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div>
            <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
              Validade
            </Label>
            <Input
              type="date"
              value={validade}
              onChange={(e) => setValidade(e.target.value)}
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div>
            <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
              Marca / fabricante
            </Label>
            <Input
              value={marca}
              onChange={(e) => setMarca(e.target.value)}
              className="mt-1 h-9 text-xs"
            />
          </div>
        </div>

        <div className="mt-3 flex items-center gap-4">
          <label className="flex items-center gap-1.5 text-[12px] text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={freteIncluso}
              onChange={(e) => setFreteIncluso(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#1B5E20]"
            />
            Frete incluso
          </label>
          {!freteIncluso && (
            <div className="flex items-center gap-1.5">
              <Label className="text-[10.5px] text-muted-foreground">Valor do frete</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={valorFrete}
                onChange={(e) => setValorFrete(e.target.value)}
                className="h-8 w-28 text-xs"
              />
            </div>
          )}
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Preço por item
            </span>
            <span className="text-[11px] text-muted-foreground">
              {preenchidos} de {itensCotacao.length} preenchido(s)
            </span>
          </div>

          <div className="rounded-lg border border-border overflow-hidden">
            <div className="grid grid-cols-12 gap-2 px-2 py-1.5 bg-muted text-[10px] font-semibold uppercase text-muted-foreground">
              <div className="col-span-5">Item</div>
              <div className="col-span-1 text-center">Qtd</div>
              <div className="col-span-2 text-right">Unitário</div>
              <div className="col-span-2 text-right">Total</div>
              <div className="col-span-2" />
            </div>
            {itensCotacao.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                Esta cotação não tem itens cadastrados.
              </div>
            ) : (
              itensCotacao.map((it) => {
                const q = Number(it.quantidade) || 0
                const v = Number(precos[it.id]) || 0
                return (
                  <div
                    key={it.id}
                    className="grid grid-cols-12 gap-2 px-2 py-1.5 border-t border-border items-center"
                  >
                    <div className="col-span-5 min-w-0">
                      <div className="text-[12px] font-medium text-foreground truncate">
                        {it.descricao}
                      </div>
                      {it.especificacao ? (
                        <div className="text-[10px] text-muted-foreground truncate">
                          {it.especificacao}
                        </div>
                      ) : null}
                    </div>
                    <div className="col-span-1 text-center text-[11.5px] text-muted-foreground tabular-nums">
                      {q} {it.unidade || ''}
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        value={precos[it.id] || ''}
                        onChange={(e) => setPrecos((p) => ({ ...p, [it.id]: e.target.value }))}
                        placeholder="0,00"
                        className="h-8 text-xs text-right"
                      />
                    </div>
                    <div className="col-span-2 text-right text-[11.5px] font-semibold tabular-nums text-foreground">
                      {v > 0 ? fmt(q * v) : '—'}
                    </div>
                    <div className="col-span-2" />
                  </div>
                )
              })
            )}
            <div className="px-2 py-1.5 border-t border-border flex justify-end">
              <span className="text-[11px] text-muted-foreground mr-2">Total da proposta:</span>
              <span className="text-[13px] font-bold text-foreground tabular-nums">
                {fmt(total)}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-3">
          <Label className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
            Observações
          </Label>
          <Textarea
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            rows={2}
            className="mt-1 text-xs"
          />
        </div>

        {erro ? (
          <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
            {erro}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 mt-4">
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
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Salvando...
              </>
            ) : (
              'Salvar proposta'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
