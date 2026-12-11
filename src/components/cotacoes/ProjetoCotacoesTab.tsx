import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { CotacaoFormDialog } from '@/components/cotacoes/CotacaoFormDialog'
import {
  ROTULO_STATUS,
  corStatus,
  montarComparativo,
  calcularEconomia,
} from '@/services/cotacoes-service'
import { FileText, Plus, Loader2, Link2, CalendarDays, Users, ChevronRight } from 'lucide-react'

// ============================================================================
// ABA COTAÇÕES DO PROJETO — Fase 5 (mockup 09)
// ============================================================================
//
// Mostra as cotações cujo `projeto_id` é ESTE projeto. O vínculo é relação
// real (decisão de arquitetura de 10/12), então basta filtrar — não há texto
// solto para casar.
//
// Duas entradas, como no mockup:
//   · "Vincular cotação existente" — pega uma cotação SEM projeto e amarra aqui
//   · "Nova cotação para este projeto" — abre o formulário já com o projeto
//
// POR QUE A LISTA É CURTA E DIRETA: o projeto não quer virar gestor de
// cotações; ele quer ver o que está comprando e em que pé está. O dedo aponta
// para a cotação completa (clique abre o detalhe).
// ============================================================================

interface Props {
  projetoId: string
  projetoNome: string
}

/**
 * Reconstrói os itens da cotação a partir dos itens das propostas.
 * `montarComparativo` percorre os ITENS DA COTAÇÃO; chamado com [] devolve
 * total 0 e o valor da cotação caía sempre no estimado. Aqui cada item de
 * proposta vira a régua do item, com a quantidade ofertada.
 */
function daCotacaoItens(itensProposta: any[], propostasDaCotacao: any[]): any[] {
  const ids = propostasDaCotacao.map((p) => String(p.id))
  const vista: Record<string, any> = {}
  for (const ip of itensProposta) {
    if (ids.indexOf(String(ip.proposta_id)) < 0) continue
    const chave = String(ip.cotacao_item_id || '')
    if (!chave || vista[chave]) continue
    vista[chave] = {
      id: chave,
      quantidade: Number(ip.quantidade_ofertada) || 0,
      unidade: '',
      valor_estimado_unitario: 0,
    }
  }
  return Object.keys(vista).map((k) => vista[k])
}

export function ProjetoCotacoesTab({ projetoId, projetoNome }: Props) {
  const navigate = useNavigate()
  const { toast } = useToast()

  const [carregando, setCarregando] = useState(true)
  const [cotacoes, setCotacoes] = useState<any[]>([])
  const [contagemForn, setContagemForn] = useState<Record<string, number>>({})
  const [valores, setValores] = useState<Record<string, number>>({})
  const [modalNova, setModalNova] = useState(false)
  const [modalVincular, setModalVincular] = useState(false)
  const [semProjeto, setSemProjeto] = useState<any[]>([])
  const [buscando, setBuscando] = useState(false)
  const [vinculando, setVinculando] = useState('')

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = (await pb.collection('cotacoes').getFullList({
        filter: 'projeto_id = "' + projetoId + '"',
        sort: '-created',
        expand: 'solicitante_id,aprovador_id',
      })) as any[]
      setCotacoes(lista)

      if (lista.length > 0) {
        // fornecedores convidados por cotação
        const filtroConv = lista.map((c) => 'cotacao_id = "' + c.id + '"').join(' || ')
        try {
          const conv = (await pb.collection('cotacoes_fornecedores').getFullList({
            filter: filtroConv,
            fields: 'cotacao_id',
          })) as any[]
          const mapa: Record<string, number> = {}
          for (const c of conv) {
            const k = String(c.cotacao_id || '')
            if (k) mapa[k] = (mapa[k] || 0) + 1
          }
          setContagemForn(mapa)
        } catch (_c) {
          setContagemForn({})
        }

        // valor exibido: última versão por fornecedor, menor total
        try {
          const props = (await pb.collection('cotacoes_propostas').getFullList({
            filter: lista.map((c) => 'cotacao_id = "' + c.id + '"').join(' || '),
            sort: '-versao',
          })) as any[]
          const itensProps = props.length
            ? ((await pb.collection('cotacoes_propostas_itens').getFullList({
                filter: props.map((p) => 'proposta_id = "' + p.id + '"').join(' || '),
              })) as any[])
            : []
          const mapaValor: Record<string, number> = {}
          for (const c of lista) {
            const daCotacao = props.filter((p) => String(p.cotacao_id) === c.id)
            const comp = montarComparativo(
              daCotacaoItens(itensProps, daCotacao),
              daCotacao,
              itensProps,
              [],
            )
            if (comp.melhorTotal && comp.melhorTotal.total > 0) {
              mapaValor[c.id] = comp.melhorTotal.total
            } else {
              mapaValor[c.id] = Number(c.valor_estimado) || 0
            }
          }
          setValores(mapaValor)
        } catch (_p) {
          const mapa: Record<string, number> = {}
          for (const c of lista) mapa[c.id] = Number(c.valor_estimado) || 0
          setValores(mapa)
        }
      } else {
        setContagemForn({})
        setValores({})
      }
    } catch (e: any) {
      toast({
        title: 'Não foi possível carregar as cotações do projeto',
        description: String(e?.message || e).slice(0, 180),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [projetoId, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const abrirVincular = async () => {
    setModalVincular(true)
    setBuscando(true)
    try {
      const lista = (await pb.collection('cotacoes').getFullList({
        filter: 'projeto_id = "" || projeto_id = null',
        sort: '-created',
      })) as any[]
      setSemProjeto(lista)
    } catch (_) {
      setSemProjeto([])
    } finally {
      setBuscando(false)
    }
  }

  const vincular = async (cotacao: any) => {
    if (vinculando) return
    setVinculando(String(cotacao.id))
    try {
      await pb.collection('cotacoes').update(String(cotacao.id), { projeto_id: projetoId })
      try {
        await pb.collection('cotacoes_eventos').create({
          cotacao_id: String(cotacao.id),
          tipo: 'comentario',
          descricao: 'Vinculada ao projeto ' + projetoNome,
          autor_id: (pb.authStore.record as any)?.id || null,
          autor_nome: (pb.authStore.record as any)?.name || '',
          origem: 'web',
        })
      } catch (_e) {
        /* trilha é acessório aqui */
      }
      toast({ title: cotacao.numero + ' vinculada ao projeto' })
      setModalVincular(false)
      await carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível vincular',
        description: String(e?.response?.message || e?.message || e).slice(0, 180),
        variant: 'destructive',
      })
    } finally {
      setVinculando('')
    }
  }

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    const s = String(v).slice(0, 10)
    const [a, m, d] = s.split('-')
    if (!a || !m || !d) return '—'
    return d + '/' + m + '/' + a
  }

  const total = useMemo(
    () => cotacoes.reduce((s, c) => s + (valores[c.id] || 0), 0),
    [cotacoes, valores],
  )

  return (
    <div className="bg-white rounded-xl border border-gray-200/90 shadow-xs">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">Cotações do projeto</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Compras vinculadas a este projeto aparecem aqui automaticamente
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[11.5px] border-gray-300 text-gray-700"
            onClick={abrirVincular}
          >
            <Link2 className="h-3.5 w-3.5 mr-1.5" /> Vincular existente
          </Button>
          <Button
            size="sm"
            className="h-8 text-[11.5px] bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
            onClick={() => setModalNova(true)}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Nova cotação
          </Button>
        </div>
      </div>

      {carregando ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground text-[12px]">
          <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando cotações...
        </div>
      ) : cotacoes.length === 0 ? (
        <div className="px-5 pb-6">
          <div className="rounded-lg border border-dashed border-gray-300 py-10 text-center">
            <FileText className="h-7 w-7 mx-auto text-gray-300" />
            <p className="mt-2 text-sm font-medium text-gray-700">
              Nenhuma cotação vinculada a este projeto
            </p>
            <p className="text-[11.5px] text-gray-500 mt-0.5">
              Crie uma nova ou vincule uma cotação que já existe.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="px-5 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Nº
                  </th>
                  <th className="text-left py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Título
                  </th>
                  <th className="text-center py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500 w-[70px]">
                    Forn.
                  </th>
                  <th className="text-right py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Valor
                  </th>
                  <th className="text-left py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500 pl-4">
                    Status
                  </th>
                  <th className="text-left py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Prazo
                  </th>
                  <th className="w-6" />
                </tr>
              </thead>
              <tbody>
                {cotacoes.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => navigate('/cotacoes/' + c.id)}
                    className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer"
                  >
                    <td className="py-2.5 font-mono text-[11px] text-gray-500">{c.numero}</td>
                    <td className="py-2.5 text-[12.5px] font-semibold text-gray-900 max-w-[220px] truncate">
                      {c.titulo}
                    </td>
                    <td className="py-2.5 text-center text-[11.5px] text-gray-600">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-gray-400" />
                        {contagemForn[c.id] || 0}
                      </span>
                    </td>
                    <td className="py-2.5 text-right text-[12px] font-bold text-gray-900 tabular-nums">
                      {valores[c.id] ? fmt(valores[c.id]) : '—'}
                    </td>
                    <td className="py-2.5 pl-4">
                      <span
                        className={
                          'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ' +
                          corStatus(String(c.status || ''))
                        }
                      >
                        {ROTULO_STATUS[String(c.status)] || c.status || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 text-[11.5px] text-gray-600">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3 w-3 text-gray-400" />
                        {fmtData(c.prazo_resposta)}
                      </span>
                    </td>
                    <td className="py-2.5 text-gray-300">
                      <ChevronRight className="h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-5 py-2.5 border-t border-gray-200">
            <span className="text-[11px] text-gray-500">
              {cotacoes.length} cotação(ões) vinculada(s)
            </span>
            <span className="text-[11px] text-gray-500">
              Total considerado:{' '}
              <strong className="text-gray-900 text-[12px] tabular-nums">{fmt(total)}</strong>
            </span>
          </div>
        </>
      )}

      {/* MODAL: NOVA COTAÇÃO JÁ VINCULADA */}
      <CotacaoFormDialog
        open={modalNova}
        onOpenChange={setModalNova}
        projetoFixo={{ id: projetoId, nome: projetoNome }}
        onCriada={() => {
          toast({ title: 'Cotação criada para o projeto' })
          carregar()
        }}
      />

      {/* MODAL: VINCULAR COTAÇÃO EXISTENTE */}
      {modalVincular && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-[560px] bg-white rounded-xl shadow-xl border border-gray-200 max-h-[80vh] flex flex-col">
            <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Vincular cotação existente</h3>
                <p className="text-[11px] text-gray-500">Só aparecem cotações ainda sem projeto</p>
              </div>
              <button
                type="button"
                onClick={() => setModalVincular(false)}
                className="text-gray-400 hover:text-gray-700 text-lg leading-none px-1"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {buscando ? (
                <div className="py-10 text-center text-[12px] text-gray-500">
                  <Loader2 className="h-4 w-4 mx-auto animate-spin" />
                </div>
              ) : semProjeto.length === 0 ? (
                <div className="py-10 text-center text-[12px] text-gray-500">
                  Nenhuma cotação sem projeto no momento.
                </div>
              ) : (
                semProjeto.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!!vinculando}
                    onClick={() => vincular(c)}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-gray-50 border border-transparent hover:border-gray-200 flex items-center gap-2"
                  >
                    <span className="font-mono text-[10.5px] text-gray-500 shrink-0">
                      {c.numero}
                    </span>
                    <span className="text-[12px] font-medium text-gray-900 truncate flex-1">
                      {c.titulo}
                    </span>
                    <span className="text-[10.5px] text-gray-500 shrink-0">
                      {c.valor_estimado ? fmt(c.valor_estimado) : '—'}
                    </span>
                    {vinculando === c.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B5E20]" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 text-gray-400" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
