import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGate } from '@/services/botoes-service'
import {
  ROTULO_STATUS,
  carregarCotacao,
  selecionarPropostaVencedora,
  type StatusCotacao,
} from '@/services/cotacoes-service'
import {
  ArrowLeft,
  Loader2,
  Check,
  FileText,
  AlertTriangle,
  Trophy,
  Download,
  ChevronDown,
} from 'lucide-react'
import { corStatus } from '@/services/cotacoes-service'
import { exportarGrade, type FormatoExport } from '@/lib/exportar-grade'

// ============================================================================
// COMPARATIVO DE PROPOSTAS — Fase 4
// ============================================================================
//
// REGRA CENTRAL: o menor preço é POR ITEM, nunca por total. Comparar totais
// esconde o fornecedor que é barato num item e caro em outro.
//
// O TOTAL de cada coluna é RECALCULADO dos itens da proposta; o valor gravado
// só aparece como conferência, quando difere.
//
// A comparação é feita AQUI, sobre itens da cotação × itens das propostas —
// nunca sobre o `valor_total` digitado no formulário.
//
// APROVAÇÃO PARCIAL (pendência 3, 22/12/2026): cada item traz a sua decisão
// (`aprovado` / `recusado` / pendente) e o motivo. O cabeçalho mostra os
// totais separados, porque "estimado" sozinho mistura item que ninguém vai
// comprar com item que vai.
// ============================================================================

interface Coluna {
  propostaId: string
  parceiroId: string
  nome: string
  /** total de TODOS os itens da proposta (inclusive recusados) */
  total: number
  gravado: number
  /**
   * TOTAL ELEGÍVEL — pendência 2, 22/12/2026.
   * ==========================================
   * Soma só os itens que AINDA PODEM SER COMPRADOS (tudo menos `reprovado`).
   * É a base do "Escolher fornecedor": item recusado não é comprado de
   * ninguém, então não pode pesar na escolha de quem fornece. Antes o
   * vencedor saía do total cheio e o item recusado podia eleger o fornecedor
   * errado.
   */
  totalElegivel: number
  /** quantos itens elegíveis esta proposta tem e quantos ela realmente cobriu */
  itensElegiveis: number
  itensCobertos: number
  /** false quando a proposta não cotou item elegível — total não é comparável */
  coberturaCompleta: boolean
  /**
   * ATENDE A QUANTIDADE PEDIDA — 22/12/2026.
   * ========================================
   * Cotar o item não basta: tem de ofertar a quantidade pedida. O total passa
   * a cobrar a quantidade PEDIDA (item 1), então quem ofertou 4 de 10 aparece
   * com o preço correto da compra — mas não tem como entregar 10.
   *
   * Sem esta flag, o fornecedor que ofertou menos vencia ficando mais barato
   * justamente por não ofertar tudo. É o mesmo defeito da cobertura, uma
   * camada abaixo.
   */
  atendeQuantidade: boolean
  /** itens elegíveis em que ofertou menos do que o pedido */
  itensInsuficientes: number
  porItem: Record<
    string,
    {
      valor_unitario: number
      quantidade_ofertada: number
      /** quantidade que a cotação PEDE — é ela que define quanto se compra */
      quantidade_pedida: number
      /** ofertou menos do que foi pedido: não atende a quantidade */
      quantidade_insuficiente: boolean
    }
  >
}

export default function CotacaoComparativoPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { podeAcao } = useGate('cotacoes')

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cotacao, setCotacao] = useState<any>(null)
  const [itens, setItens] = useState<any[]>([])
  const [propostas, setPropostas] = useState<any[]>([])
  const [itensProposta, setItensProposta] = useState<any[]>([])
  const [salvando, setSalvando] = useState(false)
  /** menu de exportação do comparativo — pendência 2 da rodada 2 */
  const [menuExport, setMenuExport] = useState(false)

  const carregar = useCallback(async () => {
    if (!id) return
    setCarregando(true)
    setErro('')
    try {
      const base = await carregarCotacao(id)
      setCotacao(base.cotacao)
      setItens(base.itens)
      try {
        const props = await pb.collection('cotacoes_propostas').getFullList({
          filter: 'cotacao_id = "' + id + '"',
          sort: '-versao,-created',
          expand: 'parceiro_id',
        })
        setPropostas(props as any[])
        const its = await pb.collection('cotacoes_propostas_itens').getFullList({
          filter: props.map((p: any) => 'proposta_id = "' + p.id + '"').join(' || ') || 'id = ""',
        })
        setItensProposta(its as any[])
      } catch (_p) {
        setPropostas([])
        setItensProposta([])
      }
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setCarregando(false)
    }
  }, [id])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /** só a ÚLTIMA versão de cada fornecedor entra na comparação */
  const ultimas = useMemo(() => {
    const porParceiro: Record<string, any> = {}
    for (const p of propostas) {
      const k = String(p.parceiro_id || '')
      const v = Number(p.versao) || 1
      if (!porParceiro[k] || v > (Number(porParceiro[k].versao) || 1)) porParceiro[k] = p
    }
    return Object.keys(porParceiro).map((k) => porParceiro[k])
  }, [propostas])

  /**
   * DECISÃO POR ITEM DA COTAÇÃO — pendência 2, 22/12/2026.
   * ======================================================
   * Mapa itemId -> aprovacao, para os totais das colunas respeitarem a
   * aprovação parcial. Vive fora de `colunas` porque `itens` muda sem as
   * propostas mudarem.
   */
  const aprovacaoPorItem = useMemo(() => {
    const m: Record<string, string> = {}
    for (const it of itens) m[String(it.id)] = String(it.aprovacao_item || 'pendente')
    return m
  }, [itens])

  /** colunas: fornecedor + total recalculado dos itens */
  const colunas = useMemo<Coluna[]>(() => {
    // itens que ainda podem ser comprados (tudo menos reprovado)
    const elegiveis = itens.filter((it) => aprovacaoPorItem[String(it.id)] !== 'reprovado')
    /**
     * QUANTIDADE PEDIDA É A QUE MANDA — pendência 1, 22/12/2026.
     * ==========================================================
     * A regra anterior somava `quantidade_ofertada × valor_unitario`. Mas eu
     * compro a quantidade que EU pedi: se o fornecedor ofertou 8 de 10, eu
     * não vou comprar 10 dele — o total precisa refletir 8 (e avisar), não
     * 10; e se ofertou 12, o excedente não me interessa, conta 10.
     *
     * Comparar ofertada contra ofertada premiava quem ofertou quantidade
     * diferente sem que o total significasse a mesma compra.
     */
    const qtdPedidaPorItem: Record<string, number> = {}
    for (const it of itens) {
      qtdPedidaPorItem[String(it.id)] = Number(it.quantidade) || 0
    }
    return ultimas.map((p: any) => {
      const meus = itensProposta.filter((ip) => String(ip.proposta_id) === String(p.id))
      const porItem: Record<string, any> = {}
      let soma = 0
      for (const ip of meus) {
        const q = Number(ip.quantidade_ofertada) || 0
        const v = Number(ip.valor_unitario) || 0
        /**
         * NOME DO CAMPO CORRETO — 22/12/2026 (pendência 1).
         * ==================================================
         * Era `ip.item_cotacao_id`, que NÃO EXISTE: a coleção
         * `cotacoes_propostas_itens` guarda `cotacao_item_id` (confirmado na
         * migration 088_cotacoes_fundacao). O mapa saía com a chave
         * `undefined` para todas as linhas e a coluna do fornecedor vinha
         * vazia em TODA linha — o comparativo parecia não ter dados.
         */
        const iid = String(ip.cotacao_item_id || '')
        const pedida = qtdPedidaPorItem[iid] || 0
        // a quantidade que entra na conta é a PEDIDA; sem pedida, a ofertada
        const qtdConta = pedida > 0 ? pedida : q
        porItem[iid] = {
          valor_unitario: v,
          quantidade_ofertada: q,
          quantidade_pedida: pedida,
          quantidade_insuficiente: pedida > 0 && q > 0 && q < pedida,
        }
        soma += qtdConta * v
      }
      // total elegível: só os itens que ainda podem ser comprados
      let somaElegivel = 0
      let cobertos = 0
      let insuficientesEleg = 0
      for (const it of elegiveis) {
        const ip = porItem[String(it.id)]
        if (!ip) continue
        const v = Number(ip.valor_unitario) || 0
        if (v <= 0) continue
        cobertos++
        if (ip.quantidade_insuficiente) insuficientesEleg++
        const pedida = Number(ip.quantidade_pedida) || 0
        const q = Number(ip.quantidade_ofertada) || 0
        somaElegivel += pedida > 0 ? pedida * v : q > 0 ? q * v : v
      }
      return {
        propostaId: String(p.id),
        parceiroId: String(p.parceiro_id || ''),
        nome: p.expand?.parceiro_id?.nome || 'Fornecedor',
        total: Math.round(soma * 100) / 100,
        gravado: Number(p.valor_total) || 0,
        totalElegivel: Math.round(somaElegivel * 100) / 100,
        itensElegiveis: elegiveis.length,
        itensCobertos: cobertos,
        coberturaCompleta: elegiveis.length > 0 && cobertos === elegiveis.length,
        atendeQuantidade: insuficientesEleg === 0,
        itensInsuficientes: insuficientesEleg,
        porItem: porItem,
      }
    })
  }, [ultimas, itensProposta, itens, aprovacaoPorItem])

  /** linhas: um item da cotação × valor unitário de cada fornecedor */
  const linhas = useMemo(() => {
    return itens.map((it) => {
      const celulas = colunas.map((c) => {
        const ip = c.porItem[String(it.id)]
        return {
          parceiroId: c.parceiroId,
          valorUnitario: ip ? Number(ip.valor_unitario) || 0 : 0,
          /**
           * TRÊS CASOS, NÃO UM — pendência 1, 22/12/2026.
           * ============================================
           * Antes: `quantidadeDiferente` (booleano). Marcava com ⚠ tanto quem
           * ofertou 8 de 10 quanto quem ofertou 12 de 10 — mas o primeiro é
           * um problema (não atende) e o segundo é irrelevante (sobra não se
           * compra). Agora:
           *   · `insuficiente` -> ⚠ vermelho: ofertou MENOS do que foi pedido
           *   · `excedente`    -> ícone cinza: ofertou MAIS, conta o pedido
           *   · `sem_qtd`      -> ofertou sem quantidade: usa a pedida
           */
          quantidadeOfertada: ip ? Number(ip.quantidade_ofertada) || 0 : 0,
          insuficiente: ip ? Boolean(ip.quantidade_insuficiente) : false,
          excedente: ip
            ? Number(ip.quantidade_ofertada) > 0 &&
              Number(it.quantidade) > 0 &&
              Number(ip.quantidade_ofertada) > Number(it.quantidade)
            : false,
        }
      })
      const validos = celulas.filter((c) => c.valorUnitario > 0)
      const menor =
        validos.length > 1
          ? Math.min.apply(
              null,
              validos.map((c) => c.valorUnitario),
            )
          : 0
      /**
       * DECISÃO DO ITEM VAI PARA O COMPARATIVO — pendência 3, 22/12/2026.
       * ==================================================================
       * Com a aprovação parcial, o comparativo precisa dizer quais itens
       * foram aprovados e quais foram recusados: sem isso o "menor total"
       * mistura item que ninguém vai comprar com item que vai, e a economia
       * calculada mente.
       */
      const decisao = String(it.aprovacao_item || 'pendente')
      return {
        itemId: String(it.id),
        descricao: it.descricao,
        quantidade: it.quantidade,
        unidade: it.unidade,
        aprovacao: decisao,
        motivo: String(it.motivo_item || ''),
        valorEstimado: (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0),
        celulas: celulas.map((c) => ({
          ...c,
          menor: menor > 0 && c.valorUnitario === menor,
        })),
      }
    })
  }, [itens, colunas])

  const totalEstimado = useMemo(
    () => linhas.reduce((s, l) => s + (l.valorEstimado || 0), 0),
    [linhas],
  )
  /** totais separados por decisão do item — pendência 3, 22/12/2026 */
  const totaisPorDecisao = useMemo(() => {
    let aprovado = 0
    let recusado = 0
    let pendente = 0
    for (const l of linhas) {
      const v = l.valorEstimado || 0
      if (l.aprovacao === 'aprovado') aprovado += v
      else if (l.aprovacao === 'reprovado') recusado += v
      else pendente += v
    }
    return {
      aprovado: Math.round(aprovado * 100) / 100,
      recusado: Math.round(recusado * 100) / 100,
      pendente: Math.round(pendente * 100) / 100,
    }
  }, [linhas])

  /**
   * ESCOLHA DO FORNECEDOR — pendência 2, 22/12/2026.
   * =================================================
   * Antes: `colunas.reduce` comparando `total` — o total CHEIO, com os itens
   * recusados dentro. Item recusado não é comprado de ninguém, então ele
   * podia eleger o fornecedor errado.
   *
   * Agora:
   *  · a base é `totalElegivel` (tudo menos reprovado);
   *  · só entra na disputa quem cotou TODOS os itens elegíveis — proposta
   *    que deixou item de fora sai mais barata sem ser melhor;
   *  · se ninguém cobriu tudo, cai no maior número de itens cobertos, para
   *    não travar a escolha (mas a tela avisa).
   */
  const disputa = useMemo(() => {
    const comPreco = colunas.filter((c) => c.totalElegivel > 0)
    /**
     * HABILITADA = cotou TODOS os itens elegíveis E ofertou a quantidade
     * pedida em todos eles. As duas coisas são o mesmo problema visto de
     * ângulos diferentes: proposta que "cobre" menos não é mais barata, é
     * incompleta.
     */
    const habilitadas = comPreco.filter((c) => c.coberturaCompleta && c.atendeQuantidade)
    return {
      candidatas: habilitadas.length ? habilitadas : comPreco,
      habilitadas: habilitadas.length,
      fora: comPreco.length - habilitadas.length,
      // quantas saíram só por quantidade (para o aviso ser específico)
      foraPorQuantidade: comPreco.filter((c) => c.coberturaCompleta && !c.atendeQuantidade).length,
    }
  }, [colunas])

  /** quantas células ofertaram menos do que o pedido — aviso de cabeçalho */
  const insuficientes = useMemo(() => {
    let n = 0
    for (const l of linhas) for (const c of l.celulas) if (c.insuficiente) n++
    return n
  }, [linhas])

  /**
   * QUANTAS OFERTAS EXCEDEM O PEDIDO — pendência 1, 22/12/2026 (rodada 2).
   * ======================================================================
   * O total já conta a quantidade PEDIDA, então o excedente não distorce o
   * preço. Mas ele não era sinalizado em lugar nenhum que somasse: só havia
   * o `+N` cinza dentro da célula, fácil de não ver. A consequência prática
   * é o usuário comparar propostas achando que leva 15 quando leva 10 — ou
   * cobrar do fornecedor a quantidade que ele ofertou a mais.
   *
   * Aqui só CONTA; o total já está certo. Aviso informativo, não erro.
   */
  const excedentes = useMemo(() => {
    let n = 0
    for (const l of linhas) for (const c of l.celulas) if (c.excedente) n++
    return n
  }, [linhas])

  const melhor = useMemo(() => {
    if (!disputa.candidatas.length) return null
    // desempate: menor elegível, depois mais itens cobertos, depois nome
    return disputa.candidatas.reduce((a, b) => {
      if (b.totalElegivel !== a.totalElegivel) {
        return b.totalElegivel < a.totalElegivel ? b : a
      }
      if (b.itensInsuficientes !== a.itensInsuficientes) {
        return b.itensInsuficientes < a.itensInsuficientes ? b : a
      }
      if (b.itensCobertos !== a.itensCobertos) {
        return b.itensCobertos > a.itensCobertos ? b : a
      }
      return a.nome.localeCompare(b.nome) <= 0 ? a : b
    })
  }, [disputa])

  /** economia comparada com a MESMA base da escolha (só itens elegíveis) */
  const totalEstimadoElegivel = useMemo(
    () =>
      linhas.reduce((s, l) => (l.aprovacao === 'reprovado' ? s : s + (l.valorEstimado || 0)), 0),
    [linhas],
  )
  const economia =
    melhor && totalEstimadoElegivel > 0 ? totalEstimadoElegivel - melhor.totalElegivel : 0

  const fmt = (v: any) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const escolher = async () => {
    if (!melhor || salvando) return
    setSalvando(true)
    try {
      /**
       * A justificativa gravada na trilha diz SOBRE O QUE a escolha foi feita.
       * Sem isso, seis meses depois ninguém sabe se o total considerou os
       * itens recusados — foi exatamente o defeito desta pendência.
       */
      const base =
        'Menor total dos itens elegíveis (' +
        melhor.itensCobertos +
        ' de ' +
        melhor.itensElegiveis +
        ', recusados fora da conta' +
        (melhor.itensInsuficientes > 0
          ? '; ressalva: quantidade abaixo do pedido em ' + melhor.itensInsuficientes + ' item(ns)'
          : '') +
        ')'
      await selecionarPropostaVencedora(String(id), melhor.propostaId, ultimas, base)
      toast({
        title: 'Proposta escolhida',
        description:
          melhor.nome +
          ' · ' +
          fmt(melhor.totalElegivel) +
          (melhor.coberturaCompleta
            ? ''
            : ' · cotou ' + melhor.itensCobertos + ' de ' + melhor.itensElegiveis + ' itens') +
          (melhor.itensInsuficientes > 0
            ? ' · ' + melhor.itensInsuficientes + ' item(ns) abaixo do pedido'
            : ''),
      })
      void carregar()
    } catch (e: any) {
      toast({
        title: 'Não foi possível escolher',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  /**
   * EXPORTAR O COMPARATIVO — pendência 2, 22/12/2026 (rodada 2).
   * ===========================================================
   * O DONO: o comparativo não exportava a si mesmo; só a lista de cotações
   * tinha arquivo. Quem decide a compra precisa levar a comparação para a
   * reunião — e a tela não saía do navegador.
   *
   * O arquivo tem UMA LINHA POR ITEM e uma coluna por fornecedor, igual à
   * tabela. Colunas fixas: item, quantidade pedida, estimado, decisão e
   * motivo. Depois uma coluna por fornecedor com o valor unitário (vazio
   * quando ele não cotou). No fim, uma linha de TOTAL que traz o CHEIO e o
   * ELEGÍVEL de cada um — é a diferença entre os dois que explica a escolha.
   */
  /**
   * ATENÇÃO AO NOME DO PARÂMETRO — 22/12/2026.
   * Era `fmt`, que sombreava o helper `fmt()` de moeda usado logo abaixo nas
   * linhas de cabeçalho: `fmt(totalEstimado)` virava "formato não é função"
   * (TS2349). Agora `formato`.
   */
  const exportarComparativo = async (formato: FormatoExport) => {
    try {
      const cols = [
        { titulo: 'Item', numerica: false, valor: (r: any) => String(r.descricao || '') },
        { titulo: 'Qtd pedida', numerica: true, valor: (r: any) => String(r.quantidade ?? '') },
        { titulo: 'Unidade', numerica: false, valor: (r: any) => String(r.unidade || '') },
        {
          titulo: 'Estimado (R$)',
          numerica: true,
          valor: (r: any) => (r.valorEstimado ? r.valorEstimado.toFixed(2) : ''),
        },
        { titulo: 'Decisão', numerica: false, valor: (r: any) => String(r.aprovacao || '') },
        { titulo: 'Motivo da recusa', numerica: false, valor: (r: any) => String(r.motivo || '') },
        ...colunas.map((c) => ({
          titulo: c.nome,
          numerica: true,
          valor: (r: any) => {
            const cel = (r.celulas || []).find(
              (x: any) => String(x.parceiroId) === String(c.parceiroId),
            )
            const v = Number(cel?.valorUnitario) || 0
            if (v <= 0) return ''
            // quantidade ofertada diferente entra entre parênteses no arquivo:
            // é a única forma de o número não mentir sobre o que se compra
            const qo = Number(cel?.quantidadeOfertada) || 0
            const qp = Number(r.quantidade) || 0
            if (cel?.insuficiente) return v.toFixed(2) + ' (oferta ' + qo + ' de ' + qp + ')'
            if (cel?.excedente) return v.toFixed(2) + ' (oferta ' + qo + ', pedido ' + qp + ')'
            return v.toFixed(2)
          },
        })),
      ]

      /** linha de total: cheio e elegível, porque é a diferença que decide */
      const totalLinha: any = {
        descricao: 'TOTAL',
        quantidade: '',
        unidade: '',
        valorEstimado: totalEstimado,
        aprovacao: '',
        motivo: '',
        celulas: [],
      }
      const colsComTotal = cols.map((c, i) => {
        if (i < 6) return c
        const filho = colunas[i - 6]
        return {
          ...c,
          valor: (r: any) => {
            if (r !== totalLinha) return c.valor(r)
            const cheio = filho.total
            const eleg = filho.totalElegivel
            if (!cheio && !eleg) return ''
            return Math.abs(cheio - eleg) >= 0.01
              ? cheio.toFixed(2) + ' (elegível ' + eleg.toFixed(2) + ')'
              : cheio.toFixed(2)
          },
        }
      })

      const cabecalho = [
        {
          rotulo: 'Cotação',
          valor: String(cotacao?.numero || '') + ' — ' + String(cotacao?.titulo || ''),
        },
        { rotulo: 'Empresa', valor: String(cotacao?.empresa || '') },
        { rotulo: 'Status', valor: String(cotacao?.status || '') },
        { rotulo: 'Itens', valor: String(itens.length) },
        { rotulo: 'Estimado', valor: fmt(totalEstimado) },
        { rotulo: 'Aprovado', valor: fmt(totaisPorDecisao.aprovado) },
        { rotulo: 'Recusado', valor: fmt(totaisPorDecisao.recusado) },
        { rotulo: 'Pendente', valor: fmt(totaisPorDecisao.pendente) },
        {
          rotulo: 'Escolhido',
          valor: melhor ? melhor.nome + ' (' + fmt(melhor.totalElegivel) + ')' : '(nenhum)',
        },
        {
          rotulo: 'Critério da escolha',
          valor:
            'Menor total dos itens elegíveis: recusados fora da conta, só quem cotou ' +
            'todos os itens elegíveis e ofertou a quantidade pedida',
        },
        { rotulo: 'Propostas', valor: String(colunas.length) },
      ]

      await exportarGrade(formato, {
        titulo: 'Comparativo ' + String(cotacao?.numero || ''),
        cabecalho,
        colunas: colsComTotal,
        linhas: [...linhas, totalLinha],
      })
    } catch (e: any) {
      toast({
        title: 'Não foi possível exportar',
        description: String(e?.message || e).slice(0, 160),
        variant: 'destructive',
      })
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando comparativo...
      </div>
    )
  }

  if (erro || !cotacao) {
    return (
      <div className="p-6">
        <Button variant="outline" size="sm" onClick={() => navigate('/cotacoes')}>
          <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Voltar
        </Button>
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">
          {erro || 'Cotação não encontrada.'}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-start gap-2 min-w-0">
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            onClick={() => navigate('/cotacoes/' + String(id))}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-foreground tracking-tight truncate">
              <span className="font-mono text-muted-foreground font-normal text-[15px] mr-2">
                {cotacao.numero}
              </span>
              Comparativo de propostas
            </h1>
            <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">{cotacao.titulo}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* EXPORTAR O COMPARATIVO — pendência 2 da rodada 2.
            Mesmos 4 formatos do `GridConfiguravel`, para a tela não ter um
            comportamento diferente das outras grades do PGE. */}
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => setMenuExport((v) => !v)}
              title="Exportar o comparativo"
              disabled={!linhas.length}
            >
              <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar
              <ChevronDown className="h-3 w-3 ml-1 text-muted-foreground" />
            </Button>
            {menuExport ? (
              <div className="absolute right-0 z-50 mt-1 w-44 rounded-lg border border-border bg-card shadow-xl">
                {(
                  [
                    { f: 'xlsx' as const, label: 'Excel (.xlsx)' },
                    { f: 'csv' as const, label: 'CSV (.csv)' },
                    { f: 'pdf' as const, label: 'PDF (.pdf)' },
                    { f: 'docx' as const, label: 'Word (.doc)' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.f}
                    type="button"
                    onClick={() => {
                      setMenuExport(false)
                      void exportarComparativo(o.f)
                    }}
                    className="w-full px-3 py-1.5 text-[11px] text-foreground hover:bg-muted text-left"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {melhor && podeAcao('editar') ? (
            <Button
              size="sm"
              className="h-9 bg-[#1B5E20] hover:bg-[#164a19] text-white shrink-0"
              onClick={() => void escolher()}
              disabled={salvando}
            >
              {salvando ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Trophy className="h-3.5 w-3.5 mr-1.5" />
              )}
              Escolher {melhor.nome}
            </Button>
          ) : null}
        </div>
      </div>

      {colunas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card py-16 text-center">
          <FileText className="h-8 w-8 mx-auto text-muted-foreground/60" />
          <p className="mt-2 text-sm font-medium text-foreground">Nenhuma proposta recebida</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Convide fornecedores e registre as propostas para comparar.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ' +
                corStatus(String(cotacao.status || ''))
              }
            >
              {ROTULO_STATUS[String(cotacao.status)] || cotacao.status}
            </span>
            <span className="text-[11.5px] text-muted-foreground">
              Estimado: <strong className="text-foreground">{fmt(totalEstimado)}</strong>
            </span>
            {/* TOTAIS POR DECISÃO — pendência 3, 22/12/2026.
                Com aprovação parcial, "estimado" sozinho engana: mostra
                quanto do valor está aprovado, recusado e ainda pendente. */}
            {totaisPorDecisao.aprovado > 0 || totaisPorDecisao.recusado > 0 ? (
              <>
                {totaisPorDecisao.aprovado > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                    aprovado {fmt(totaisPorDecisao.aprovado)}
                  </span>
                ) : null}
                {totaisPorDecisao.recusado > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                    recusado {fmt(totaisPorDecisao.recusado)}
                  </span>
                ) : null}
                {totaisPorDecisao.pendente > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    pendente {fmt(totaisPorDecisao.pendente)}
                  </span>
                ) : null}
              </>
            ) : null}
            {/* MELHOR TOTAL PASSOU A SER O ELEGÍVEL — pendência 2, 22/12/2026.
                O número antigo somava os itens recusados e não era o critério
                da escolha: mostrava um valor que ninguém vai pagar. */}
            {melhor ? (
              <span className="text-[11.5px] text-muted-foreground">
                Melhor total:{' '}
                <strong className="text-foreground">{fmt(melhor.totalElegivel)}</strong>
                {totaisPorDecisao.recusado > 0 ? (
                  <span className="text-[10px]"> (sem recusados)</span>
                ) : null}
                {' · '}
                {economia < 0 ? 'Acima do estimado' : 'Economia'}:{' '}
                <strong className={economia >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                  {fmt(Math.abs(economia))}
                  {totalEstimadoElegivel > 0
                    ? ' (' + ((Math.abs(economia) / totalEstimadoElegivel) * 100).toFixed(1) + '%)'
                    : ''}
                </strong>
              </span>
            ) : null}
            {/* AVISO DE COBERTURA — quem não cotou tudo não é "mais barato",
                é incompleto. Aparece só quando a escolha caiu em proposta
                parcial ou quando alguma ficou de fora por isso. */}
            {melhor && !melhor.coberturaCompleta ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                <AlertTriangle className="h-2.5 w-2.5" />
                {melhor.nome} cotou {melhor.itensCobertos} de {melhor.itensElegiveis} itens
              </span>
            ) : null}
            {/* ESCOLHIDO COM RESSALVA DE QUANTIDADE — 22/12/2026.
                Quando ninguém atende tudo, a escolha cai na melhor proposta
                mesmo assim, mas a tela diz o que está faltando. Sem isso o
                usuário lê "Escolher X" e não sabe que X não entrega o pedido. */}
            {melhor && melhor.coberturaCompleta && !melhor.atendeQuantidade ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                <AlertTriangle className="h-2.5 w-2.5" />
                {melhor.nome} ofertou menos do pedido em {melhor.itensInsuficientes}{' '}
                {melhor.itensInsuficientes === 1 ? 'item' : 'itens'}
              </span>
            ) : null}
            {/* QUANTIDADE INSUFICIENTE — pendência 1, 22/12/2026.
                O total agora cobra a quantidade PEDIDA. Se o fornecedor
                ofertou menos, o número dele fica correto para a compra mas
                ele não consegue entregar: precisa aparecer no cabeçalho, não
                só no ⚠ da célula. */}
            {insuficientes > 0 ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
                title="Ofertou menos do que a quantidade pedida em N células: a conta usa a pedida, mas o fornecimento não atende"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {insuficientes} oferta(s) abaixo do pedido
              </span>
            ) : null}
            {/* OFERTA ACIMA DO PEDIDO — pendência 1 da rodada 2.
                Informativo (cinza, não vermelho): o total está certo, mas o
                usuário precisa saber que a proposta oferece mais do que foi
                pedido — o excedente não entra na compra nem no preço. */}
            {excedentes > 0 ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
                title="Ofertou mais do que a quantidade pedida: a conta usa a PEDIDA e o excedente não entra na compra"
              >
                {excedentes} oferta(s) acima do pedido
              </span>
            ) : null}
            {disputa.fora > 0 && melhor && melhor.coberturaCompleta ? (
              <span
                className="text-[10px] text-muted-foreground"
                title="Ficaram fora da disputa: não cotaram todos os itens elegíveis ou ofertaram menos do que a quantidade pedida"
              >
                {disputa.fora} proposta(s) fora
                {disputa.foraPorQuantidade > 0
                  ? ' (' + disputa.foraPorQuantidade + ' por quantidade abaixo do pedido)'
                  : ' por não cotar todos os itens'}
              </span>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-card overflow-x-auto">
            <table className="w-full border-collapse text-[12px] min-w-[720px]">
              <thead>
                <tr className="bg-muted text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-3 py-2 text-right">Estimado</th>
                  {colunas.map((c) => (
                    <th key={c.propostaId} className="px-3 py-2 text-right">
                      <div className="truncate max-w-[140px]" title={c.nome}>
                        {c.nome}
                      </div>
                      <div className="text-[9.5px] font-normal normal-case text-muted-foreground">
                        {fmt(c.totalElegivel)}
                        {!c.atendeQuantidade ? (
                          <span
                            className="ml-1 text-red-600"
                            title={
                              'Ofertou menos do que a quantidade pedida em ' +
                              c.itensInsuficientes +
                              ' item(ns): não atende o pedido'
                            }
                          >
                            ↓
                          </span>
                        ) : null}
                        {!c.coberturaCompleta ? (
                          <span
                            className="ml-1 text-amber-600"
                            title={
                              'Cotou ' +
                              c.itensCobertos +
                              ' de ' +
                              c.itensElegiveis +
                              ' itens elegíveis'
                            }
                          >
                            ({c.itensCobertos}/{c.itensElegiveis})
                          </span>
                        ) : null}
                        {c.gravado > 0 && Math.abs(c.gravado - c.total) >= 0.01 ? (
                          <span className="inline-flex items-center gap-0.5 ml-1 text-amber-600">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {fmt(c.gravado)}
                          </span>
                        ) : null}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.itemId} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{l.descricao}</span>
                        {/* selo da decisão do item — pendência 3, 22/12/2026 */}
                        {l.aprovacao === 'aprovado' ? (
                          <span className="shrink-0 rounded-full border border-emerald-300 bg-emerald-50 px-1 py-0.5 text-[8.5px] font-semibold text-emerald-800">
                            aprovado
                          </span>
                        ) : l.aprovacao === 'reprovado' ? (
                          <span
                            className="shrink-0 rounded-full border border-red-300 bg-red-50 px-1 py-0.5 text-[8.5px] font-semibold text-red-700"
                            title={l.motivo || undefined}
                          >
                            recusado
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {l.quantidade} {l.unidade || ''}
                      </div>
                      {l.aprovacao === 'reprovado' && l.motivo ? (
                        <div className="text-[9px] text-red-600 mt-0.5" title={l.motivo}>
                          {String(l.motivo).slice(0, 80)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                      {l.valorEstimado ? fmt(l.valorEstimado) : '—'}
                    </td>
                    {l.celulas.map((cel) => (
                      <td
                        key={cel.parceiroId}
                        className={
                          'px-3 py-1.5 text-right tabular-nums ' +
                          (cel.menor ? 'text-emerald-700 font-bold' : 'text-foreground')
                        }
                      >
                        {cel.valorUnitario ? (
                          <span className="inline-flex items-center gap-1">
                            {cel.menor ? <Check className="h-3 w-3" /> : null}
                            {fmt(cel.valorUnitario)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                        {cel.insuficiente ? (
                          <span
                            className="inline-flex items-center gap-0.5 ml-1 text-[9.5px] font-normal text-red-600 align-middle"
                            title={
                              'Ofertou ' +
                              cel.quantidadeOfertada +
                              ' de uma quantidade pedida maior: o total cobra a quantidade PEDIDA e o fornecedor não a atende'
                            }
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {cel.quantidadeOfertada}
                          </span>
                        ) : cel.excedente ? (
                          <span
                            className="inline-flex items-center ml-1 text-[9.5px] font-normal text-muted-foreground align-middle"
                            title={
                              'Ofertou ' +
                              cel.quantidadeOfertada +
                              ', acima do pedido: a conta usa a quantidade PEDIDA'
                            }
                          >
                            +{cel.quantidadeOfertada}
                          </span>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/50 font-semibold">
                  <td className="px-3 py-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                    Total
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {totalEstimado ? fmt(totalEstimado) : '—'}
                  </td>
                  {colunas.map((c) => (
                    <td key={c.propostaId} className="px-3 py-2 text-right tabular-nums">
                      {/* O rodapé continua mostrando o total CHEIO (é o que a
                          proposta vale), mas agora com o elegível logo abaixo
                          quando os dois diferem: é a diferença que explica por
                          que o vencedor não é o de menor total. */}
                      {c.total ? fmt(c.total) : '—'}
                      {Math.abs(c.total - c.totalElegivel) >= 0.01 ? (
                        <div className="text-[9.5px] font-normal text-emerald-700">
                          {fmt(c.totalElegivel)} elegível
                        </div>
                      ) : null}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
