import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import { CotacaoFormDialog } from '@/components/cotacoes/CotacaoFormDialog'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { useApp } from '@/context/AppContext'
import { useFiltroPersistente } from '@/hooks/use-filtro-persistente'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Plus,
  Search,
  LayoutList,
  Columns3,
  Download,
  Link2,
  CalendarDays,
  Users,
  RefreshCw,
} from 'lucide-react'
import { ROTULO_STATUS, corStatus, type StatusCotacao } from '@/services/cotacoes-service'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { Paperclip, History, Pencil, Trash2, Loader2 } from 'lucide-react'

// ============================================================================
// COTAÇÕES — lista e quadro (mesma tela, duas visões)
// ============================================================================
//
// UMA tela, DUAS VISÕES (lista e quadro). Mesma consulta, mesmos filtros,
// mesma permissão — o Kanban e o CRUD de Tarefas divergiram por serem telas
// separadas; aqui não se repete.
//
// ITEM (d) DO DONO (11/12/2026): botão de ATUALIZAR ao lado do filtro de
// empresas. Ele recarrega a lista e as contagens sem sair da tela e sem
// perder busca/filtros — é o "atualizar" que faltava quando alguém convidava
// fornecedor ou registrava proposta em outra aba.
// ============================================================================

const COLUNAS_QUADRO: StatusCotacao[] = [
  'rascunho',
  'aberta',
  'em_analise',
  'aguardando_aprovacao',
  'aprovada',
  'concluida',
]

export default function CotacoesPage() {
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')
  /**
   * EXCLUSÃO COM CONFIRMAÇÃO — item c, 22/12/2026.
   * Guarda a cotação clicada; o diálogo abaixo lê daqui. `null` = fechado.
   */
  /**
   * MENU DE COLUNAS AO LADO DE LISTA/QUADRO — item g, 22/12/2026.
   * ==============================================================
   * O DONO: "criar menu de colunas à direita do botão quadro com opções para
   * exibir/ocultar/renomear".
   *
   * O editor JÁ EXISTE dentro do `GridConfiguravel` (exibir, ocultar,
   * renomear, arrastar, largura, persistência por usuário). Este estado
   * apenas o abre de fora, pela prop `menuColunas` que a grade já suporta —
   * nada de um segundo editor paralelo, que duplicaria a regra e as duas
   * versões divergiriam.
   *
   * O botão só aparece na visão LISTA: no Quadro não há colunas.
   */
  const [menuColunas, setMenuColunas] = useState(false)
  const [excluindo, setExcluindo] = useState<any>(null)
  const [apagando, setApagando] = useState(false)

  const confirmarExclusao = async () => {
    if (!excluindo) return
    setApagando(true)
    try {
      await pb.collection('cotacoes').delete(String(excluindo.id))
      toast({ title: 'Cotação excluída', description: String(excluindo.numero || '') })
      setExcluindo(null)
      await carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível excluir',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    } finally {
      setApagando(false)
    }
  }
  const navigate = useNavigate()
  const { empresas } = useApp()

  const [carregando, setCarregando] = useState(true)
  const [cotacoes, setCotacoes] = useState<any[]>([])
  const [contagemForn, setContagemForn] = useState<Record<string, number>>({})
  /** soma dos itens por cotação — itens a/f, 22/12/2026 */
  const [valorPorCotacao, setValorPorCotacao] = useState<Record<string, number>>({})
  /**
   * MOTIVO DA RECUSA POR COTAÇÃO — pendência 2, 22/12/2026.
   * A grade é uma linha por cotação, então o motivo dos itens entra
   * agregado: texto para a coluna/export e contagem para o selo.
   */
  const [motivosRecusa, setMotivosRecusa] = useState<Record<string, string>>({})
  const [itensRecusados, setItensRecusados] = useState<Record<string, number>>({})
  /**
   * EVENTOS DA TRILHA POR COTAÇÃO — pendência 5, 22/12/2026.
   * ========================================================
   * O dono: o export da grade não leva a contagem de eventos de cada cotação.
   * Quem audita fora do sistema precisa saber quais cotações TÊM histórico e
   * quantas linhas — a coluna entrega isso no arquivo sem abrir uma por uma.
   *
   * `eventosUltimo[k]` traz o tipo do evento MAIS RECENTE, que é a pergunta
   * seguinte natural ("quantos eventos" → "qual foi o último").
   */
  /**
   * RÓTULO DO TIPO DE EVENTO para o arquivo exportado — pendência 5.
   * O SELECT guarda `sincronizacao_valor`; numa planilha entregue a alguém,
   * "reajuste de valor" se lê e "sincronizacao_valor" não.
   */
  const ROTULO_EVENTO_GRADE: Record<string, string> = {
    criacao: 'criação',
    abertura: 'abertura',
    convite: 'convite',
    proposta_recebida: 'proposta recebida',
    proposta_selecionada: 'proposta selecionada',
    envio_aprovacao: 'envio para aprovação',
    aprovacao: 'aprovação',
    reprovacao: 'reprovação',
    solicitacao_alteracao: 'solicitação de alteração',
    conclusao: 'conclusão',
    cancelamento: 'cancelamento',
    comentario: 'comentário',
    aprovacao_item: 'decisão por item',
    reabertura_item: 'item reaberto',
    sincronizacao_valor: 'reajuste de valor',
  }
  const [eventosPorCotacao, setEventosPorCotacao] = useState<Record<string, number>>({})
  const [eventosUltimo, setEventosUltimo] = useState<Record<string, string>>({})
  const [visao, setVisao] = useState<'lista' | 'quadro'>(() => {
    try {
      return localStorage.getItem('cotacoes_visao') === 'quadro' ? 'quadro' : 'lista'
    } catch (_) {
      return 'lista'
    }
  })
  /** ITEM 3 (14/12/2026): filtros de cotações persistidos por usuário. */
  const usuarioCot = (() => {
    try {
      return String((window as any).__pgeUserEmail || '')
    } catch (_) {
      return ''
    }
  })()
  const [busca, setBusca] = useFiltroPersistente<string>('cotacoes.lista', 'busca', '', usuarioCot)
  const [filtroStatus, setFiltroStatus] = useFiltroPersistente<string>(
    'cotacoes.lista',
    'status',
    'todos',
    usuarioCot,
  )
  const [filtroEmpresa, setFiltroEmpresa] = useFiltroPersistente<string>(
    'cotacoes.lista',
    'empresa',
    'todas',
    usuarioCot,
  )
  const [atualizando, setAtualizando] = useState(false)
  const [formAberto, setFormAberto] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = await pb.collection('cotacoes').getFullList({
        sort: '-created',
        expand: 'projeto_id,tarefa_id,ata_id,solicitante_id,aprovador_id',
      })
      /**
       * VALOR REAL DE CADA COTAÇÃO — itens a e f, 22/12/2026.
       * ====================================================
       * O DONO: "a lista de cotações e o card valor em aberto estão sem
       * valores" e "valor estimado deve assumir o valor da cotação".
       *
       * CAUSA RAIZ MEDIDA: a lista inteira lia `c.valor_estimado`, um campo
       * que só é gravado se alguém o digitar no formulário. Das 12 cotações,
       * TODAS tinham `valor_estimado = 0` — e a COT-0012 tem item de
       * R$ 4.000,00. Então a coluna Valor mostrava "—" e o card "Valor em
       * aberto" mostrava R$ 0,00.
       *
       * AGORA: somo os itens de todas as cotações de uma vez (uma consulta,
       * não uma por cotação) e uso esse total. O campo gravado fica como
       * reserva quando a cotação não tem item.
       */
      const somaItens: Record<string, number> = {}
      /**
       * MOTIVO DA RECUSA POR COTAÇÃO — pendência 2, 22/12/2026.
       * ======================================================
       * O DONO: o export da grade não leva `motivo_item`. Como a grade é uma
       * linha por COTAÇÃO, o motivo entra agregado por cotação:
       *   · `motivosRecusa[k]`   -> "Descrição: motivo" separado por " | "
       *   · `itensRecusados[k]`  -> quantos itens foram recusados
       * Sem isso o arquivo exportado não explicava nenhuma decisão.
       */
      const motivosRecusa: Record<string, string> = {}
      const itensRecusados: Record<string, number> = {}
      try {
        const its = await pb.collection('cotacoes_itens').getFullList({
          fields:
            'cotacao_id,quantidade,valor_estimado_unitario,descricao,aprovacao_item,motivo_item,ordem',
          sort: 'ordem',
        })
        for (const it of its as any[]) {
          const k = String(it.cotacao_id || '')
          if (!k) continue
          const q = Number(it.quantidade) || 0
          const u = Number(it.valor_estimado_unitario) || 0
          somaItens[k] = (somaItens[k] || 0) + q * u
          if (String(it.aprovacao_item || '') === 'reprovado') {
            itensRecusados[k] = (itensRecusados[k] || 0) + 1
            const motivo = String(it.motivo_item || '').trim()
            const desc = String(it.descricao || '').trim()
            const pedaco = desc && motivo ? desc + ': ' + motivo : motivo || desc
            if (pedaco) {
              motivosRecusa[k] = motivosRecusa[k] ? motivosRecusa[k] + ' | ' + pedaco : pedaco
            }
          }
        }
      } catch (_si) {
        /* sem itens legíveis: cai no campo gravado */
      }
      setValorPorCotacao(somaItens)
      setMotivosRecusa(motivosRecusa)
      setItensRecusados(itensRecusados)

      /**
       * CONTAGEM DE EVENTOS POR COTAÇÃO — pendência 5.
       * Uma consulta só, agrupada em memória: são poucas cotações e a
       * trilha é imutável, então não há risco de ler valor parcial.
       */
      try {
        const evs = await pb.collection('cotacoes_eventos').getFullList({
          fields: 'cotacao_id,tipo,created',
          sort: 'created',
        })
        const cont: Record<string, number> = {}
        const ultimo: Record<string, string> = {}
        for (const e of evs as any[]) {
          const k = String(e.cotacao_id || '')
          if (!k) continue
          cont[k] = (cont[k] || 0) + 1
          // ordenado por created: o último que passar é o mais recente
          ultimo[k] = String(e.tipo || '')
        }
        setEventosPorCotacao(cont)
        setEventosUltimo(ultimo)
      } catch (_ev) {
        /* contagem é informativa: não impede a lista */
      }
      setCotacoes(lista)
      try {
        const convites = await pb.collection('cotacoes_fornecedores').getFullList({
          fields: 'cotacao_id',
        })
        const mapa: Record<string, number> = {}
        for (const c of convites as any[]) {
          const k = String(c.cotacao_id || '')
          if (k) mapa[k] = (mapa[k] || 0) + 1
        }
        setContagemForn(mapa)
      } catch (_c) {
        /* contagem é informativa: não impede a lista */
      }
    } catch (e: any) {
      toast({
        title: 'Não foi possível carregar as cotações',
        description: String(e?.message || e).slice(0, 200),
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    try {
      localStorage.setItem('cotacoes_visao', visao)
    } catch (_v) {
      /* navegador sem localStorage: vale só nesta sessão */
    }
  }, [visao])

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return cotacoes.filter((c) => {
      if (filtroStatus !== 'todos' && String(c.status || '') !== filtroStatus) return false
      if (filtroEmpresa !== 'todas' && String(c.empresa || '') !== filtroEmpresa) return false
      if (!t) return true
      const alvo = [c.numero, c.titulo, c.empresa, c.centro_resultado]
        .map((x) => String(x || '').toLowerCase())
        .join(' ')
      return alvo.indexOf(t) >= 0
    })
  }, [cotacoes, busca, filtroStatus, filtroEmpresa])

  /**
   * VALOR DA COTAÇÃO — soma dos itens, com o campo gravado como reserva.
   * item f do dono (22/12/2026): "valor estimado deve assumir o valor da
   * cotação". A cotação COT-0012 tem item de R$ 4.000 e valor_estimado 0;
   * usar o campo cru mostrava "—" na lista e R$ 0,00 no card.
   */
  const valorDe = useCallback(
    (c: any): number => {
      const s = valorPorCotacao[String(c?.id || '')]
      if (s !== undefined && s > 0) return s
      return Number(c?.valor_estimado) || 0
    },
    [valorPorCotacao],
  )

  /**
   * COLUNAS DA LISTA — item e do dono (22/12/2026).
   * ==============================================
   * O DONO: "as colunas da lista de cotações devem ser reorganizáveis,
   * redimensionáveis por clique e arrasto e ordenáveis por clique simples".
   *
   * A lista era um `grid-cols-12` fixo: nenhuma coluna se movia, nenhuma
   * largura mudava, e clicar no cabeçalho não ordenava nada. Agora usa o
   * `GridConfiguravel` — o mesmo componente das outras grades do PGE, que já
   * persiste a configuração por usuário.
   *
   * A COLUNA ANEXO é o item d: mostra o ícone de clipe quando a cotação tem
   * arquivo, com a contagem no title.
   */
  const colunasLista = useMemo<ColunaGrid<any>[]>(
    () => [
      {
        key: 'numero',
        titulo: 'Número',
        largura: 130,
        min: 100,
        fixa: true,
        render: (c: any) => (
          <span className="font-mono text-[11px] text-muted-foreground">{c.numero || '—'}</span>
        ),
        valorOrdenacao: (c: any) => String(c.numero || ''),
      },
      {
        key: 'titulo',
        titulo: 'Título',
        largura: 320,
        min: 160,
        render: (c: any) => {
          const v = vinculoDe(c)
          return (
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-foreground truncate">{c.titulo}</div>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span
                  className={
                    'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ' +
                    corStatus(String(c.status || ''))
                  }
                >
                  {ROTULO_STATUS[String(c.status)] || c.status || '—'}
                </span>
                {v && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1 py-0.5 text-[9.5px] text-muted-foreground"
                    title={v.nome}
                  >
                    <Link2 className="h-2.5 w-2.5" /> {v.tipo}
                  </span>
                )}
              </div>
            </div>
          )
        },
        valorOrdenacao: (c: any) => String(c.titulo || '').toLowerCase(),
      },
      {
        key: 'empresa',
        titulo: 'Empresa',
        largura: 130,
        min: 90,
        /**
         * EMPRESA COM ÍCONE + NOME — item d, 22/12/2026.
         * ==============================================
         * O DONO: "a coluna empresa na lista de cotações deve exibir ícone +
         * nome da empresa". Era só texto cinza — indistinguível numa lista em
         * que a empresa é o primeiro filtro mental de quem lê.
         *
         * `EmpresaIcon` já existia e é usado no filtro e nos cartões; aqui ele
         * entra na CÉLULA, com a sigla/cor da identidade visual quando não há
         * logomarca cadastrada. O texto fica como `valorTexto` para o export
         * não levar a sigla no lugar do nome.
         */
        render: (c: any) => (
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <EmpresaIcon nome={String(c.empresa || '')} className="h-3.5 w-3.5 shrink-0" />
            <span className="text-[11.5px] text-foreground truncate">{c.empresa || '—'}</span>
          </span>
        ),
        valorOrdenacao: (c: any) => String(c.empresa || ''),
        valorTexto: (c: any) => String(c.empresa || ''),
      },
      {
        key: 'fornecedores',
        titulo: 'Forn.',
        largura: 70,
        min: 55,
        alinhamento: 'center',
        render: (c: any) => (
          <span className="text-[11.5px] text-muted-foreground">{contagemForn[c.id] || 0}</span>
        ),
        valorOrdenacao: (c: any) => contagemForn[c.id] || 0,
      },
      {
        /** COLUNA ANEXO — item d do dono, 22/12/2026 */
        key: 'anexo',
        titulo: 'Anexo',
        largura: 70,
        min: 55,
        alinhamento: 'center',
        tooltip: 'Clipe = a cotação tem arquivo anexado. O número é a quantidade.',
        render: (c: any) => {
          const n = Array.isArray(c.anexos) ? c.anexos.length : 0
          if (!n) return <span className="text-[11px] text-muted-foreground/50">—</span>
          return (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1B5E20]"
              title={n + ' arquivo(s) anexado(s): ' + (c.anexos as any[]).join(', ')}
            >
              <Paperclip className="h-3.5 w-3.5" />
              {n}
            </span>
          )
        },
        valorOrdenacao: (c: any) => (Array.isArray(c.anexos) ? c.anexos.length : 0),
      },
      {
        /**
         * MOTIVO DA RECUSA — pendência 2, 22/12/2026.
         * ============================================
         * O DONO: "o motivo_item não sai no export da grade de cotações".
         *
         * A grade é uma linha por COTAÇÃO e o motivo é por ITEM. A coluna
         * mostra a contagem de itens recusados e o `valorTexto` entrega o
         * motivo de cada um — é o `valorTexto` que o export do
         * `GridConfiguravel` lê, porque `render` devolve ReactNode e não
         * serve para arquivo.
         */
        key: 'motivo_recusa',
        titulo: 'Recusados',
        largura: 150,
        min: 90,
        tooltip:
          'Itens recusados nesta cotação. O texto do motivo vai no arquivo exportado, um por item.',
        render: (c: any) => {
          const n = itensRecusados[String(c.id)] || 0
          if (!n) return <span className="text-[11px] text-muted-foreground/50">—</span>
          return (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-red-700"
              title={motivosRecusa[String(c.id)] || ''}
            >
              {n}
            </span>
          )
        },
        valorOrdenacao: (c: any) => itensRecusados[String(c.id)] || 0,
        valorNumero: (c: any) => itensRecusados[String(c.id)] || 0,
        valorTexto: (c: any) => motivosRecusa[String(c.id)] || '',
        filtravel: false,
      },
      {
        /**
         * EVENTOS DA TRILHA — pendência 5, 22/12/2026.
         * =============================================
         * A contagem no `render` (para leitura) e no `valorTexto` (para o
         * arquivo exportado, que é o que o `GridConfiguravel` lê). O texto
         * junta a contagem com o tipo do ÚLTIMO evento: "4 (último:
         * reajuste de valor)" responde de imediato se a cotação andou.
         */
        key: 'eventos',
        titulo: 'Eventos',
        largura: 110,
        min: 80,
        alinhamento: 'center',
        tooltip:
          'Quantos eventos a trilha desta cotação tem, e qual foi o mais recente. A contagem vai no arquivo exportado.',
        render: (c: any) => {
          const n = eventosPorCotacao[String(c.id)] || 0
          if (!n) return <span className="text-[11px] text-muted-foreground/50">—</span>
          return (
            <span
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
              title={'Último evento: ' + (eventosUltimo[String(c.id)] || '—')}
            >
              <History className="h-3 w-3" />
              {n}
            </span>
          )
        },
        valorOrdenacao: (c: any) => eventosPorCotacao[String(c.id)] || 0,
        valorNumero: (c: any) => eventosPorCotacao[String(c.id)] || 0,
        valorTexto: (c: any) => {
          const n = eventosPorCotacao[String(c.id)] || 0
          if (!n) return ''
          const u = eventosUltimo[String(c.id)] || ''
          return n + (u ? ' (último: ' + (ROTULO_EVENTO_GRADE[u] || u) + ')' : '')
        },
        filtravel: false,
      },
      {
        key: 'prazo',
        titulo: 'Prazo',
        largura: 115,
        min: 90,
        render: (c: any) => (
          <span className="text-[11.5px] text-muted-foreground inline-flex items-center gap-1">
            <CalendarDays className="h-3 w-3" /> {fmtData(c.prazo_resposta)}
          </span>
        ),
        valorOrdenacao: (c: any) => String(c.prazo_resposta || ''),
      },
      {
        key: 'valor',
        titulo: 'Valor',
        largura: 130,
        min: 100,
        alinhamento: 'right',
        render: (c: any) => {
          const v = valorDe(c)
          return (
            <span className="text-[12px] font-semibold text-foreground tabular-nums">
              {v > 0 ? fmt(v) : '—'}
            </span>
          )
        },
        valorOrdenacao: (c: any) => valorDe(c),
      },
      {
        /**
         * COLUNA DE AÇÕES — item c, 22/12/2026.
         * =======================================
         * O DONO: "incluir coluna com botões de ação editar e excluir na
         * grade/lista de cotações".
         *
         * Decisões:
         *  · `fixa` — ação não é dado: rolar até o fim da tabela para
         *    achar "excluir" é o tipo de atrito que faz o usuário abrir a
         *    cotação só para apagar.
         *  · `podeAcao` — quem não tem permissão não vê o botão (o servidor
         *    também recusa; a tela evita oferecer o que daria 403).
         *  · `stopPropagation` — a linha inteira navega para o detalhe; sem
         *    isto, clicar em "excluir" ABRIRIA a cotação antes de apagar.
         *  · excluir pede confirmação e mostra o número da cotação: apagar
         *    documento com um clique sem confirmação não é aceitável.
         */
        key: 'acoes',
        titulo: 'Ações',
        largura: 84,
        min: 70,
        alinhamento: 'center',
        fixa: true,
        tooltip: 'Editar abre o formulário; excluir pede confirmação.',
        render: (c: any) => (
          <span className="inline-flex items-center gap-1" onClick={(ev) => ev.stopPropagation()}>
            {podeAcao('editar') ? (
              <button
                type="button"
                title="Editar cotação (abre a cotação no modo de edição)"
                onClick={(ev) => {
                  ev.stopPropagation()
                  /**
                   * ABRE A COTAÇÃO, não um formulário solto na lista.
                   * A edição de cotação envolve dados, itens, anexos, convites
                   * e valor — tudo já está na tela de detalhe, que tem o botão
                   * "Editar cotação". Montar um segundo editor aqui duplicaria
                   * a regra em dois lugares (o defeito do `cotacoes-service` ×
                   * `cotacoes_decisao` que já corrigi duas vezes).
                   */
                  navigate('/cotacoes/' + String(c.id) + '?editar=1')
                }}
                className="h-6 w-6 inline-flex items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <Pencil className="h-3 w-3" />
              </button>
            ) : null}
            {podeAcao('excluir') ? (
              <button
                type="button"
                title="Excluir cotação"
                onClick={(ev) => {
                  ev.stopPropagation()
                  setExcluindo(c)
                }}
                className="h-6 w-6 inline-flex items-center justify-center rounded border border-border text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            ) : null}
          </span>
        ),
        valorOrdenacao: () => '',
      },
    ],
    [contagemForn, valorDe, podeAcao],
  )

  const kpis = useMemo(() => {
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    let abertas = 0
    let aguardando = 0
    let aprovadasMes = 0
    let valorAberto = 0
    const mesAtual = hoje.getMonth()
    const anoAtual = hoje.getFullYear()
    for (const c of cotacoes) {
      const s = String(c.status || '')
      if (s === 'rascunho' || s === 'aberta' || s === 'em_analise') {
        abertas++
        /* valor REAL: soma dos itens; o campo gravado é só reserva */
        valorAberto += valorDe(c)
      }
      if (s === 'aguardando_aprovacao') aguardando++
      if (s === 'aprovada' || s === 'concluida') {
        const d = c.created ? new Date(c.created) : null
        if (d && d.getMonth() === mesAtual && d.getFullYear() === anoAtual) aprovadasMes++
      }
    }
    return { abertas, aguardando, aprovadasMes, valorAberto }
  }, [cotacoes, valorPorCotacao])

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const fmtData = (v: any) => {
    if (!v) return '—'
    try {
      const s = String(v).slice(0, 10)
      const [a, m, d] = s.split('-')
      if (!a || !m || !d) return '—'
      return d + '/' + m + '/' + a
    } catch (_) {
      return '—'
    }
  }

  const vinculoDe = (c: any) => {
    if (c.projeto_id) return { tipo: 'Projeto', nome: c.expand?.projeto_id?.nome || 'Projeto' }
    if (c.tarefa_id) return { tipo: 'Tarefa', nome: c.expand?.tarefa_id?.titulo || 'Tarefa' }
    if (c.ata_id) return { tipo: 'Ata', nome: c.expand?.ata_id?.titulo || 'Ata' }
    return null
  }

  const exportarCsv = () => {
    const cab = [
      'Numero',
      'Titulo',
      'Empresa',
      'Status',
      'Prazo',
      'ValorEstimado',
      'Vinculo',
      'ItensRecusados',
      'MotivoRecusa',
    ]
    const linhas = filtradas.map((c) => {
      const v = vinculoDe(c)
      return [
        c.numero,
        c.titulo,
        c.empresa,
        ROTULO_STATUS[String(c.status)] || c.status,
        fmtData(c.prazo_resposta),
        Number(c.valor_estimado) || 0,
        v ? v.tipo : '',
        itensRecusados[String(c.id)] || 0,
        motivosRecusa[String(c.id)] || '',
      ]
    })
    const csv = [cab, ...linhas]
      .map((l) => l.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(';'))
      .join('\n')
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'cotacoes.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4 pb-8">
      {/* ---------------- CABEÇALHO ---------------- */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
        <div>
          <h1 className="text-2xl lg:text-[26px] font-bold text-foreground tracking-tight">
            Cotações
          </h1>
          <p className="text-xs sm:text-[13px] text-muted-foreground mt-0.5">
            Solicitações de compra, propostas de fornecedores e aprovações
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9" onClick={exportarCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar CSV
          </Button>
          {podeAcao('novo') && (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white font-bold"
              onClick={() => setFormAberto(true)}
            >
              <Plus className="h-4 w-4 mr-1.5" /> Nova cotação
            </Button>
          )}
        </div>
      </div>

      {/* ---------------- KPIs ---------------- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { rotulo: 'Em aberto', valor: String(kpis.abertas) },
          { rotulo: 'Aguardando aprovação', valor: String(kpis.aguardando) },
          { rotulo: 'Aprovadas no mês', valor: String(kpis.aprovadasMes) },
          { rotulo: 'Valor em aberto', valor: fmt(kpis.valorAberto) },
        ].map((k) => (
          <div key={k.rotulo} className="rounded-xl border border-border bg-card p-3">
            <div className="text-[10.5px] uppercase tracking-wide text-muted-foreground font-semibold">
              {k.rotulo}
            </div>
            <div className="text-lg font-bold text-foreground mt-0.5">{k.valor}</div>
          </div>
        ))}
      </div>

      {/* ---------------- BARRA DE FILTROS ---------------- */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-[380px]">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por número, título ou empresa..."
            className="h-9 pl-8 text-xs"
          />
        </div>
        <select
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value)}
          className="h-9 rounded-md border border-border bg-background px-2 text-xs"
        >
          <option value="todos">Status: todos</option>
          <option value="rascunho">Rascunho</option>
          <option value="aberta">Aberta</option>
          <option value="em_analise">Em análise</option>
          <option value="aguardando_aprovacao">Aguardando aprovação</option>
          <option value="aprovada">Aprovada</option>
          <option value="reprovada">Reprovada</option>
          <option value="concluida">Concluída</option>
          <option value="cancelada">Cancelada</option>
        </select>
        <Select value={filtroEmpresa} onValueChange={(v) => setFiltroEmpresa(v)}>
          <SelectTrigger
            className="h-9 min-w-[170px] max-w-[220px] bg-white border-border text-xs font-medium"
            aria-label="Filtro de empresa"
          >
            <div className="flex items-center gap-1.5 truncate">
              {filtroEmpresa !== 'todas' ? (
                <EmpresaIcon nome={filtroEmpresa} className="h-3.5 w-3.5" />
              ) : (
                <Users className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              )}
              <span className="truncate">
                {filtroEmpresa === 'todas' ? 'Todas empresas' : filtroEmpresa}
              </span>
            </div>
          </SelectTrigger>
          <SelectContent align="start" className="w-[220px] bg-white">
            <SelectItem value="todas">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-gray-400" />
                <span>Todas empresas</span>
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

        {/* item d — atualizar ao lado do filtro de empresas */}
        <button
          type="button"
          onClick={async () => {
            if (atualizando) return
            setAtualizando(true)
            try {
              await carregar()
            } finally {
              setAtualizando(false)
            }
          }}
          disabled={atualizando}
          title="Atualizar a lista"
          aria-label="Atualizar a lista"
          className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-[#1B5E20] hover:bg-muted/50 disabled:opacity-60"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (atualizando ? 'animate-spin' : '')} />
        </button>

        <div className="ml-auto inline-flex rounded-md border border-border overflow-hidden">
          <button
            type="button"
            onClick={() => setVisao('lista')}
            className={
              'h-9 px-2.5 text-xs inline-flex items-center gap-1 ' +
              (visao === 'lista'
                ? 'bg-[#1B5E20] text-white font-semibold'
                : 'bg-background text-muted-foreground')
            }
          >
            <LayoutList className="h-3.5 w-3.5" /> Lista
          </button>
          <button
            type="button"
            onClick={() => setVisao('quadro')}
            className={
              'h-9 px-2.5 text-xs inline-flex items-center gap-1 border-l border-border ' +
              (visao === 'quadro'
                ? 'bg-[#1B5E20] text-white font-semibold'
                : 'bg-background text-muted-foreground')
            }
          >
            <Columns3 className="h-3.5 w-3.5" /> Quadro
          </button>
          {/* MENU DE COLUNAS — item g. Só na visão lista, porque no quadro
              não existe coluna para exibir/ocultar/renomear. */}
          {visao === 'lista' ? (
            <button
              type="button"
              onClick={() => setMenuColunas((v) => !v)}
              className={
                'h-9 inline-flex items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-semibold transition-colors ' +
                (menuColunas
                  ? 'border-[#1B5E20] bg-[#1B5E20] text-white'
                  : 'border-border bg-card text-foreground hover:bg-muted')
              }
              title="Exibir, ocultar e renomear colunas desta lista"
            >
              <Columns3 className="h-3.5 w-3.5" /> Colunas
            </button>
          ) : null}
        </div>
      </div>

      {/* ---------------- CONTEÚDO ---------------- */}
      {carregando ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center text-sm text-muted-foreground">
          Carregando cotações...
        </div>
      ) : filtradas.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center">
          <p className="text-[13px] text-muted-foreground">Nenhuma cotação encontrada.</p>
          {podeAcao('novo') && (
            <Button
              size="sm"
              className="mt-3 bg-[#1B5E20] hover:bg-[#164a19] text-white"
              onClick={() => setFormAberto(true)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Criar a primeira
            </Button>
          )}
        </div>
      ) : visao === 'lista' ? (
        <GridConfiguravel
          id="cotacoes-lista"
          generico={null as unknown as any}
          colunas={colunasLista}
          linhas={filtradas}
          chaveLinha={(c: any, i: number) => String(c.id || i)}
          onRowClick={(c: any) => navigate('/cotacoes/' + c.id)}
          vazio="Nenhuma cotação encontrada."
          alturaMax={620}
          menuColunas={menuColunas}
          onFecharColunas={() => setMenuColunas(false)}
          exportar
          tituloExport="Cotações"
          cabecalhoExport={[
            { rotulo: 'Busca', valor: busca || '(todas)' },
            { rotulo: 'Status', valor: filtroStatus },
            { rotulo: 'Empresa', valor: filtroEmpresa },
            { rotulo: 'Registros', valor: String(filtradas.length) },
            { rotulo: 'Valor total', valor: fmt(kpis.valorAberto) },
            {
              rotulo: 'Itens recusados',
              valor: String(
                Object.keys(itensRecusados).reduce((s, k) => s + (itensRecusados[k] || 0), 0),
              ),
            },
          ]}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-2">
          {COLUNAS_QUADRO.map((col) => {
            const doCol = filtradas.filter((c) => String(c.status || 'rascunho') === col)
            return (
              <div
                key={col}
                className="rounded-xl border border-border bg-muted/30 p-2 min-h-[140px]"
              >
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-foreground">
                    {ROTULO_STATUS[col]}
                  </span>
                  <span className="text-[10px] text-muted-foreground bg-background rounded-full px-1.5 border border-border">
                    {doCol.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {doCol.map((c) => {
                    const v = vinculoDe(c)
                    return (
                      <div
                        key={c.id}
                        onClick={() => navigate('/cotacoes/' + c.id)}
                        className="rounded-lg border border-border bg-card p-2 shadow-xs cursor-pointer hover:border-[#1B5E20]/40"
                      >
                        <div className="font-mono text-[9.5px] text-muted-foreground">
                          {c.numero}
                        </div>
                        <div className="text-[11.5px] font-semibold text-foreground leading-snug mt-0.5 line-clamp-2">
                          {c.titulo}
                        </div>
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="text-[11px] font-bold text-foreground tabular-nums">
                            {c.valor_estimado ? fmt(c.valor_estimado) : '—'}
                          </span>
                          {v && <Link2 className="h-3 w-3 text-muted-foreground" />}
                        </div>
                        <div className="flex items-center justify-between mt-1 text-[9.5px] text-muted-foreground">
                          <span className="inline-flex items-center gap-0.5">
                            <Users className="h-2.5 w-2.5" /> {contagemForn[c.id] || 0}
                          </span>
                          <span>{fmtData(c.prazo_resposta)}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* CONFIRMAÇÃO DE EXCLUSÃO — item c.
          Mostra o NÚMERO e o TÍTULO: com 12 linhas iguais na tela, "tem
          certeza?" sem dizer o que será apagado não é confirmação. */}
      {excluindo ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl">
            <div className="text-sm font-bold text-foreground">Excluir cotação?</div>
            <p className="text-[12px] text-muted-foreground mt-1">
              <strong className="text-foreground">{excluindo.numero}</strong> —{' '}
              {excluindo.titulo || '(sem título)'}
            </p>
            <p className="text-[11.5px] text-red-600 mt-2">
              Os itens, propostas, convites e a trilha desta cotação também saem. Não há como
              desfazer.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setExcluindo(null)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => void confirmarExclusao()}
                disabled={apagando}
              >
                {apagando ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                Excluir
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <CotacaoFormDialog
        open={formAberto}
        onOpenChange={setFormAberto}
        onCriada={() => {
          toast({ title: 'Cotação criada' })
          carregar()
        }}
      />
    </div>
  )
}
