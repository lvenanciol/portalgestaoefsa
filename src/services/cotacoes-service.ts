// ============================================================================
// COTAÇÕES — serviços
// ============================================================================
//
// Regras de negócio que vivem AQUI (e não na tela):
//   · numeração COT-AAAA-0001 por ano, sequencial e sem buraco
//   · criação da cotação + itens + anexos + evento de trilha numa operação
//   · transições de status permitidas
//   · comparativo (menor preço POR ITEM) e decisão no servidor
//
// POR QUE NUMERAÇÃO NO CLIENTE: o PocketBase não tem sequence. A proteção
// contra duplicata é o índice único `idx_cotacoes_numero` — se duas pessoas
// criarem ao mesmo tempo, a segunda recebe erro de unicidade e o código tenta
// de novo com o próximo número.
//
// ANEXOS (item b, 11/12/2026): o campo `anexos` aceita QUALQUER tipo de
// arquivo (mimeTypes vazio na coleção), até 10 por cotação e 50 MB cada.
// Quando há arquivo, o create vai por FormData — é a única forma de o
// PocketBase receber o campo `file`. Sem arquivo, segue JSON.
// ============================================================================

import pb from '@/lib/pocketbase/client'

export type StatusCotacao =
  | 'rascunho'
  | 'aberta'
  | 'em_analise'
  | 'aguardando_aprovacao'
  | 'aprovada'
  | 'reprovada'
  | 'devolvida'
  | 'concluida'
  | 'cancelada'

export interface ItemCotacao {
  /** id existe só para o React; não vai ao banco como id */
  chave: string
  descricao: string
  especificacao: string
  quantidade: number | ''
  unidade: string
  valor_estimado_unitario: number | ''
}

export interface DadosCotacao {
  titulo: string
  descricao?: string
  empresa?: string
  centro_resultado?: string
  solicitante_id?: string
  prioridade?: string
  prazo_resposta?: string
  data_necessidade?: string
  moeda?: string
  valor_estimado?: number | ''
  projeto_id?: string
  tarefa_id?: string
  ata_id?: string
  /** 11/12/2026 — aprovador(es). O singular continua sendo gravado com o
   *  primeiro da lista, para as telas e relatórios que já o leem. */
  aprovador_id?: string
  aprovador_ids?: string[]
  prazo_aprovacao?: string
  /** responsável e parceiros/contatos responsáveis, iguais aos de tarefas */
  responsavel?: string
  parceiros?: string[]
  responsaveis_ids?: string[]
  centro_resultado_codigo?: string
  observacoes?: string
  status?: StatusCotacao
  /** ANEXOS (item b): qualquer tipo de arquivo. */
  arquivos?: File[]
  itens: ItemCotacao[]
}

/** Ano corrente em BRT — o número é anual, e a virada de ano não pode
 *  acontecer à meia-noite UTC (21h de Brasília). */
export function anoAtual(): number {
  const agora = new Date()
  const brt = new Date(agora.getTime() - 3 * 60 * 60 * 1000)
  return brt.getUTCFullYear()
}

/**
 * Próximo número da sequência: COT-AAAA-0001.
 *
 * Busca a MAIOR cotação do ano corrente e soma 1. O índice único garante que
 * duas criações simultâneas não produzam o mesmo número.
 */
export async function proximoNumero(): Promise<string> {
  const ano = anoAtual()
  const prefixo = 'COT-' + ano + '-'
  let maior = 0
  try {
    const lista = await pb.collection('cotacoes').getList(1, 200, {
      filter: 'numero ~ "' + prefixo + '"',
      sort: '-numero',
      fields: 'numero',
    })
    for (const r of lista.items as any[]) {
      const n = String(r.numero || '')
      if (!n.startsWith(prefixo)) continue
      const seq = parseInt(n.slice(prefixo.length), 10)
      if (!isNaN(seq) && seq > maior) maior = seq
    }
  } catch (_) {
    /* sem permissão de leitura ainda? o número começa em 1 e o índice único
       protege — a tela de cotação só abre com o módulo concedido */
  }
  const seq = String(maior + 1).padStart(4, '0')
  return prefixo + seq
}

/**
 * Transições válidas. O que não está aqui não é oferecido na tela.
 *
 * ALINHADO AO SERVIDOR EM 22/12/2026 — e isto era um resquício do item b:
 * o hook `cotacoes_decisao.js` já aceitava decidir a partir de `aberta`, mas
 * ESTA tabela (que a tela usa para habilitar/desabilitar ação) continuava
 * com a regra antiga. Resultado: o modal escondia a decisão mesmo com o
 * servidor pronto — duas fontes da mesma regra, uma corrigida e a outra não.
 *
 * REGRA: `aberta` decide direto (aprovar/reprovar) E envia para aprovação.
 * `em_analise` existe como estado opcional, não como passagem obrigatória.
 */
export const TRANSICOES: Record<StatusCotacao, StatusCotacao[]> = {
  rascunho: ['aberta', 'cancelada'],
  aberta: ['em_analise', 'aguardando_aprovacao', 'aprovada', 'reprovada', 'devolvida', 'cancelada'],
  em_analise: ['aguardando_aprovacao', 'aprovada', 'reprovada', 'devolvida', 'cancelada'],
  aguardando_aprovacao: ['aprovada', 'reprovada', 'devolvida'],
  devolvida: ['em_analise', 'aguardando_aprovacao', 'cancelada'],
  aprovada: ['concluida', 'cancelada'],
  reprovada: ['cancelada'],
  concluida: [],
  cancelada: [],
}

export function podeTransicionar(de: StatusCotacao, para: StatusCotacao): boolean {
  return (TRANSICOES[de] || []).indexOf(para) >= 0
}

export const ROTULO_STATUS: Record<string, string> = {
  rascunho: 'Rascunho',
  aberta: 'Aberta',
  em_analise: 'Em análise',
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovada: 'Aprovada',
  reprovada: 'Reprovada',
  devolvida: 'Devolvida',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
}

/** Cor do badge por status — mesmo critério do CrudPage do projeto. */
export function corStatus(s: string): string {
  const v = String(s || '').toLowerCase()
  if (v === 'concluida' || v === 'aprovada' || v === 'aberta')
    return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (v === 'aguardando_aprovacao' || v === 'devolvida')
    return 'bg-amber-50 text-amber-700 border-amber-200'
  if (v === 'em_analise') return 'bg-blue-50 text-blue-700 border-blue-200'
  if (v === 'reprovada' || v === 'cancelada') return 'bg-red-50 text-red-700 border-red-200'
  return 'bg-gray-100 text-gray-700 border-gray-200'
}

/**
 * REGRAVA `cotacoes.valor_estimado` A PARTIR DOS ITENS — pendência 2, 22/12/2026.
 * ==========================================================================
 * O valor exibido já é a soma dos itens (feita na leitura), mas o CAMPO no
 * banco ficava em 0. Isso quebra qualquer coisa que leia a cotação fora da
 * tela nova: relatório, exportação, integração, consulta direta ao PocketBase.
 *
 * Aqui a soma vai de volta para o banco. Chame depois de criar/editar/
 * remover item. Nunca lança: falhar aqui não pode impedir a edição do item.
 *
 * `manterSeVazio` evita zerar uma cotação antiga que tem valor no campo e
 * nenhum item com preço — sobrescrever com 0 apagaria dado legítimo.
 */
export async function sincronizarValorEstimado(
  cotacaoId: string,
  opts?: { manterSeVazio?: boolean },
): Promise<number | null> {
  if (!cotacaoId) return null
  try {
    const its = await pb.collection('cotacoes_itens').getFullList({
      filter: 'cotacao_id = "' + cotacaoId + '"',
      fields: 'quantidade,valor_estimado_unitario',
    })
    let soma = 0
    for (const it of its as any[]) {
      soma += (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0)
    }
    soma = Math.round(soma * 100) / 100
    if (soma === 0 && opts && opts.manterSeVazio) return null

    /**
     * LER ANTES DE GRAVAR — a trilha precisa do valor ANTERIOR.
     * Sem isso o evento registraria "0 -> 17.519" toda vez, mesmo quando
     * nada mudou, e a trilha viraria ruído em vez de registro.
     */
    let anterior: number | null = null
    try {
      const cot = await pb.collection('cotacoes').getOne(cotacaoId, {
        fields: 'valor_estimado,numero',
      })
      anterior = Number((cot as any).valor_estimado) || 0
    } catch (_lerAnterior) {
      /* sem o valor anterior não há como registrar de->para: pula a trilha */
    }

    await pb.collection('cotacoes').update(cotacaoId, { valor_estimado: soma })

    /**
     * TRILHA DO REAJUSTE PELA TELA — pendência 1, 22/12/2026.
     * ======================================================
     * A edição de item já regravava `valor_estimado`, mas não deixava
     * rastro. Cotação é documento de compra: valor que muda sem registro
     * de quando e quanto não se defende depois. Só grava quando o valor
     * REALMENTE mudou (>= R$ 0,01), para a trilha não encher de evento
     * idêntico a cada abertura de item.
     *
     * Nunca lança: falhar na trilha não pode desfazer a edição do item.
     */
    if (anterior !== null && Math.abs(anterior - soma) >= 0.01) {
      try {
        const me = pb.authStore.model as any
        await pb.collection('cotacoes_eventos').create({
          cotacao_id: cotacaoId,
          tipo: 'sincronizacao_valor',
          descricao:
            'Valor estimado realinhado pela edição de item: ' +
            anterior.toFixed(2) +
            ' -> ' +
            soma.toFixed(2),
          valor_novo: { de: anterior, para: soma, origem: 'tela' },
          autor_id: me?.id || undefined,
          autor_nome: me?.name || me?.email || 'usuário',
          origem: 'web',
        })
      } catch (_ev) {
        /* silencioso de propósito: a edição já foi gravada */
      }
    }
    return soma
  } catch (e) {
    console.warn('[cotacoes] valor_estimado não sincronizado:', e)
    return null
  }
}

/** Grava um evento na trilha. Nunca falha a operação principal por causa disto. */
async function registrarEvento(
  cotacaoId: string,
  tipo: string,
  descricao: string,
  valorNovo?: any,
): Promise<void> {
  try {
    const u = pb.authStore.record as any
    await pb.collection('cotacoes_eventos').create({
      cotacao_id: cotacaoId,
      tipo: tipo,
      descricao: descricao,
      valor_novo: valorNovo ? JSON.stringify(valorNovo) : null,
      autor_id: u?.id || null,
      autor_nome: u?.name || u?.email || '',
      origem: 'web',
    })
  } catch (e) {
    console.warn('[cotacoes] trilha não gravada:', e)
  }
}

/**
 * Cria a cotação com os itens e os anexos.
 *
 * ORDEM: cotação primeiro (precisa do id para os itens), depois itens, depois
 * a trilha. Se a cotação falhar por número duplicado, tenta 3 vezes com o
 * próximo número — é a corrida descrita no topo deste arquivo.
 */
export async function criarCotacao(dados: DadosCotacao): Promise<any> {
  if (!String(dados.titulo || '').trim()) throw new Error('Informe o título da cotação.')

  let ultimoErro: any = null
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const numero = await proximoNumero()
    try {
      const registro: any = {
        numero: numero,
        titulo: String(dados.titulo).trim(),
        descricao: dados.descricao || '',
        empresa: dados.empresa || '',
        centro_resultado: dados.centro_resultado || '',
        status: dados.status || 'aberta',
        prioridade: dados.prioridade || 'Normal',
        moeda: dados.moeda || 'BRL',
        observacoes: dados.observacoes || '',
      }
      if (dados.solicitante_id) registro.solicitante_id = dados.solicitante_id
      if (dados.prazo_resposta) registro.prazo_resposta = dados.prazo_resposta
      if (dados.data_necessidade) registro.data_necessidade = dados.data_necessidade
      if (dados.valor_estimado !== '' && dados.valor_estimado !== undefined)
        registro.valor_estimado = Number(dados.valor_estimado) || 0
      if (dados.projeto_id) registro.projeto_id = dados.projeto_id
      if (dados.tarefa_id) registro.tarefa_id = dados.tarefa_id
      if (dados.ata_id) registro.ata_id = dados.ata_id
      // APROVADOR MÚLTIPLO (11/12/2026 — item f): grava a lista e mantém o
      // singular com o primeiro, que é o campo que as telas antigas leem.
      const listaAprov = Array.isArray(dados.aprovador_ids) ? dados.aprovador_ids : []
      const aprovFinal = listaAprov.length
        ? listaAprov
        : dados.aprovador_id
          ? [dados.aprovador_id]
          : []
      if (aprovFinal.length) {
        registro.aprovador_ids = aprovFinal
        registro.aprovador_id = aprovFinal[0]
      }
      // RESPONSÁVEL E PARCEIROS — mesma estrutura de `tarefas` (item c).
      // Os usuários do portal que representam esses parceiros entram em
      // `responsaveis_ids`, a régua usada para filtrar os vínculos (item d).
      if (dados.responsavel) registro.responsavel = String(dados.responsavel).slice(0, 120)
      if (Array.isArray(dados.parceiros) && dados.parceiros.length)
        registro.parceiros = dados.parceiros
      if (Array.isArray(dados.responsaveis_ids) && dados.responsaveis_ids.length)
        registro.responsaveis_ids = dados.responsaveis_ids
      if (dados.centro_resultado_codigo)
        registro.centro_resultado_codigo = String(dados.centro_resultado_codigo).slice(0, 40)
      if (dados.prazo_aprovacao) registro.prazo_aprovacao = dados.prazo_aprovacao

      let criada: any
      if (dados.arquivos && dados.arquivos.length > 0) {
        const fd = new FormData()
        for (const k of Object.keys(registro)) {
          const v = (registro as any)[k]
          if (v === undefined || v === null) continue
          fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
        }
        for (const arq of dados.arquivos) fd.append('anexos', arq)
        criada = await pb.collection('cotacoes').create(fd)
      } else {
        criada = await pb.collection('cotacoes').create(registro)
      }

      // itens
      const itensValidos = (dados.itens || []).filter((i) => String(i.descricao || '').trim())
      for (let k = 0; k < itensValidos.length; k++) {
        const it = itensValidos[k]
        try {
          await pb.collection('cotacoes_itens').create({
            cotacao_id: criada.id,
            ordem: k + 1,
            descricao: String(it.descricao).trim(),
            especificacao: it.especificacao || '',
            quantidade: Number(it.quantidade) || 0,
            unidade: it.unidade || 'un',
            valor_estimado_unitario: Number(it.valor_estimado_unitario) || 0,
          })
        } catch (eItem) {
          console.warn('[cotacoes] item ' + (k + 1) + ' não gravado:', eItem)
        }
      }

      await registrarEvento(
        criada.id,
        'criacao',
        'Cotação criada com ' +
          itensValidos.length +
          ' item(ns)' +
          (dados.arquivos && dados.arquivos.length
            ? ' e ' + dados.arquivos.length + ' anexo(s)'
            : ''),
        {
          numero: criada.numero,
          itens: itensValidos.length,
          anexos: (dados.arquivos || []).length,
        },
      )

      return criada
    } catch (err: any) {
      ultimoErro = err
      const msg = String(err?.response?.message || err?.message || err)
      /* corrida de numeração: o índice único recusou, tenta o próximo */
      if (/numero/i.test(msg) && /unique|index|constraint/i.test(msg)) continue
      throw err
    }
  }
  throw ultimoErro || new Error('Não foi possível gerar o número da cotação.')
}

/** Carrega uma cotação com itens, vínculos expandidos e trilha. */
export async function carregarCotacao(id: string): Promise<{
  cotacao: any
  itens: any[]
  eventos: any[]
}> {
  const cotacao = await pb.collection('cotacoes').getOne(id, {
    expand: 'projeto_id,tarefa_id,ata_id,solicitante_id,aprovador_id,decidido_por',
  })
  // ========================================================================
  // NOMES DAS PESSOAS — resolvidos no SERVIDOR (defeito medido na Fase 4)
  //
  // `expand` de solicitante_id/aprovador_id/decidido_por volta VAZIO para
  // outra pessoa, sem erro: `users.listRule` é `id = @request.auth.id` e o
  // PocketBase respeita a regra da coleção expandida. Era o "por — em ..."
  // da trilha e o "Aprovador: não definido" do detalhe — parecia dado
  // faltando, era RLS.
  // ========================================================================
  try {
    const partes: any = await pb.send(
      '/backend/v1/cotacoes/participantes?cotacao_id=' + encodeURIComponent(id),
      { method: 'GET' },
    )
    cotacao.expand = cotacao.expand || {}
    const junta = (campo: string, p: any) => {
      if (p && (p.nome || p.email)) {
        cotacao.expand[campo] = { id: p.id, name: p.nome, email: p.email }
      }
    }
    junta('solicitante_id', partes && partes.solicitante)
    junta('aprovador_id', partes && partes.aprovador)
    junta('decidido_por', partes && partes.decidido_por)
  } catch (_p) {
    /* sem os nomes a tela mostra —, nunca quebra */
  }
  let itens: any[] = []
  try {
    itens = await pb.collection('cotacoes_itens').getFullList({
      filter: 'cotacao_id = "' + id + '"',
      sort: 'ordem',
    })
  } catch (_i) {
    /* sem itens: cotação recém-criada */
  }
  let eventos: any[] = []
  try {
    eventos = await pb.collection('cotacoes_eventos').getFullList({
      filter: 'cotacao_id = "' + id + '"',
      sort: '-created',
    })
  } catch (_e) {
    /* sem trilha ainda */
  }
  return { cotacao, itens, eventos }
}

/** Muda o status gravando a transição na trilha. */
export async function mudarStatus(
  cotacao: any,
  novo: StatusCotacao,
  extras?: { justificativa?: string },
): Promise<void> {
  const atual = String(cotacao.status || 'rascunho') as StatusCotacao
  if (!podeTransicionar(atual, novo)) {
    throw new Error(
      'Não é possível ir de "' +
        (ROTULO_STATUS[atual] || atual) +
        '" para "' +
        (ROTULO_STATUS[novo] || novo) +
        '".',
    )
  }
  const patch: any = { status: novo }
  if (extras?.justificativa) patch.justificativa = extras.justificativa
  if (novo === 'aprovada' || novo === 'reprovada') {
    patch.decidido_em = new Date().toISOString()
  }
  await pb.collection('cotacoes').update(cotacao.id, patch)

  const rotulo = ROTULO_STATUS[novo] || novo
  await registrarEvento(
    cotacao.id,
    novo === 'aprovada'
      ? 'aprovacao'
      : novo === 'reprovada'
        ? 'reprovacao'
        : novo === 'devolvida'
          ? 'solicitacao_alteracao'
          : novo === 'concluida'
            ? 'conclusao'
            : novo === 'cancelada'
              ? 'cancelamento'
              : 'abertura',
    'Status alterado para ' + rotulo + (extras?.justificativa ? ': ' + extras.justificativa : ''),
    { de: atual, para: novo },
  )
}

// ============================================================================
// FASE 3 — COMPARATIVO DE PROPOSTAS
// ============================================================================
//
// REGRA CENTRAL (mockup 06): o menor preço é POR ITEM, nunca por total.
// Comparar totais esconde o item em que um fornecedor é caro e outro barato —
// é justamente a informação que decide a compra.
//
// COMPARAÇÃO É POR PREÇO UNITÁRIO. Quantidade ofertada diferente da solicitada
// torna o total incomparável; a célula continua aparecendo, mas sinalizada.
//
// A ÚLTIMA VERSÃO de cada fornecedor é a que conta (a v1 fica no histórico).
// O total da coluna é RECALCULADO dos itens, nunca lido de `valor_total`.
// ============================================================================

export interface CelulaComparativo {
  itemId: string
  valorUnitario: number
  valorTotal: number
  /** é o menor preço unitário deste item entre as propostas que o ofertaram */
  menor: boolean
  /** a quantidade ofertada difere da solicitada → total não comparável */
  quantidadeDivergente: boolean
}

export interface ColunaComparativo {
  propostaId: string
  parceiroId: string
  fornecedor: string
  versao: number
  status: string
  /** soma dos itens da proposta (não o valor_total digitado) */
  total: number
  /** valor_total gravado na proposta, para conferência */
  totalDeclarado: number
  prazoEntregaDias: number
  condicaoPagamento: string
  recebidoEm: string
  celulas: Record<string, CelulaComparativo>
  itensOfertados: number
  /** venceu o menor preço em quantos itens */
  itensVencidos: number
}

export interface Comparativo {
  itens: any[]
  colunas: ColunaComparativo[]
  estimadoTotal: number
  /** o estimado veio dos itens (soma qtd × unitário), não do cabeçalho */
  estimadoPorItem: boolean
  melhorTotal: ColunaComparativo | null
  selecionada: ColunaComparativo | null
  /** proposta que serve de base para a economia (selecionada, senão a de menor total) */
  baseEconomia: ColunaComparativo | null
  economia: number
  economiaPct: number
}

/** Última versão por fornecedor — é o que entra no comparativo. */
export function ultimaVersaoPorFornecedor(propostas: any[]): any[] {
  const mapa: Record<string, any> = {}
  for (const p of propostas || []) {
    const pid = String(p.parceiro_id || '')
    if (!pid) continue
    const atual = mapa[pid]
    if (!atual || Number(p.versao) > Number(atual.versao)) mapa[pid] = p
  }
  return Object.keys(mapa).map((k) => mapa[k])
}

/**
 * Monta a matriz item × fornecedor.
 *
 * @param itens           cotacoes_itens da cotação (na ordem)
 * @param propostas       cotacoes_propostas da cotação
 * @param itensProposta   cotacoes_propostas_itens de TODAS as propostas
 * @param convidados      cotacoes_fornecedores (define a ordem das colunas)
 */
export function montarComparativo(
  itens: any[],
  propostas: any[],
  itensProposta: any[],
  convidados: any[],
): Comparativo {
  const ultimas = ultimaVersaoPorFornecedor(propostas)

  // itens por proposta, indexados pelo item da cotação
  const porProposta: Record<string, Record<string, any>> = {}
  for (const ip of itensProposta || []) {
    const pid = String(ip.proposta_id || '')
    const iid = String(ip.cotacao_item_id || '')
    if (!pid || !iid) continue
    if (!porProposta[pid]) porProposta[pid] = {}
    porProposta[pid][iid] = ip
  }

  const nomeDe = (p: any) =>
    p?.expand?.parceiro_id?.nome || p?.expand?.parceiro_id?.documento || 'Fornecedor'

  // ordem: convidados primeiro (inclusive quem não respondeu), depois quem
  // tem proposta sem ter sido convidado pelo fluxo
  const ordem: any[] = []
  const vistos: Record<string, boolean> = {}
  for (const c of convidados || []) {
    const pid = String(c.parceiro_id || '')
    if (!pid || vistos[pid]) continue
    vistos[pid] = true
    const p = ultimas.filter((x) => String(x.parceiro_id) === pid)[0]
    if (p) ordem.push(p)
    else
      ordem.push({
        __semProposta: true,
        parceiro_id: pid,
        expand: { parceiro_id: c.expand?.parceiro_id },
      })
  }
  for (const p of ultimas) {
    const pid = String(p.parceiro_id || '')
    if (vistos[pid]) continue
    vistos[pid] = true
    ordem.push(p)
  }

  const colunas: ColunaComparativo[] = ordem.map((p) => {
    const celulas: Record<string, CelulaComparativo> = {}
    let total = 0
    let ofertados = 0
    if (!p.__semProposta) {
      const mapaItens = porProposta[String(p.id)] || {}
      for (const it of itens || []) {
        const ip = mapaItens[String(it.id)]
        if (!ip) continue
        const vu = Number(ip.valor_unitario) || 0
        if (vu <= 0) continue
        const qSolic = Number(it.quantidade) || 0
        const qOfert = Number(ip.quantidade_ofertada)
        const qtd = isNaN(qOfert) ? qSolic : qOfert
        const valorTotal = qtd * vu
        celulas[String(it.id)] = {
          itemId: String(it.id),
          valorUnitario: vu,
          valorTotal: valorTotal,
          menor: false,
          quantidadeDivergente: Math.abs(qtd - qSolic) > 0.0001,
        }
        total += valorTotal
        ofertados++
      }
    }
    return {
      propostaId: String(p.id || ''),
      parceiroId: String(p.parceiro_id || ''),
      fornecedor: nomeDe(p),
      versao: Number(p.versao) || 0,
      status: String(p.status || (p.__semProposta ? 'sem_proposta' : 'recebida')),
      total: total,
      totalDeclarado: Number(p.valor_total) || 0,
      prazoEntregaDias: Number(p.prazo_entrega_dias) || 0,
      condicaoPagamento: String(p.condicao_pagamento || ''),
      recebidoEm: String(p.recebido_em || p.created || ''),
      celulas: celulas,
      itensOfertados: ofertados,
      itensVencidos: 0,
    }
  })

  // menor preço POR ITEM — compara unitário, não total
  for (const it of itens || []) {
    const iid = String(it.id)
    let menorValor = Infinity
    for (const col of colunas) {
      const c = col.celulas[iid]
      if (c && c.valorUnitario > 0 && c.valorUnitario < menorValor) menorValor = c.valorUnitario
    }
    if (!isFinite(menorValor)) continue
    for (const col of colunas) {
      const c = col.celulas[iid]
      if (!c) continue
      // tolerância de centavo: empate marca todos
      if (Math.abs(c.valorUnitario - menorValor) <= 0.005) {
        c.menor = true
        col.itensVencidos++
      }
    }
  }

  // estimado: soma dos itens; cabeçalho só como reserva
  let estimadoItens = 0
  for (const it of itens || []) {
    estimadoItens += (Number(it.quantidade) || 0) * (Number(it.valor_estimado_unitario) || 0)
  }

  const comProposta = colunas.filter((c) => c.propostaId)
  let melhorTotal: ColunaComparativo | null = null
  for (const c of comProposta) {
    if (!melhorTotal || c.total < melhorTotal.total) melhorTotal = c
  }
  const selecionada = comProposta.filter((c) => c.status === 'selecionada')[0] || null
  const baseEconomia = selecionada || melhorTotal

  return {
    itens: itens || [],
    colunas: colunas,
    estimadoTotal: estimadoItens,
    estimadoPorItem: estimadoItens > 0,
    melhorTotal: melhorTotal,
    selecionada: selecionada,
    baseEconomia: baseEconomia,
    economia: 0,
    economiaPct: 0,
  }
}

/**
 * Calcula economia contra o estimado, já com a base escolhida.
 * Separado de montarComparativo para a tela poder usar o estimado do
 * cabeçalho quando a cotação não tem valor estimado por item.
 */
export function calcularEconomia(
  estimado: number,
  base: ColunaComparativo | null,
): { economia: number; economiaPct: number } {
  if (!base || !(estimado > 0)) return { economia: 0, economiaPct: 0 }
  const economia = estimado - base.total
  return { economia: economia, economiaPct: (economia / estimado) * 100 }
}

/**
 * Marca a proposta vencedora e devolve as outras selecionadas ao estado
 * anterior (só uma vencedora por cotação). Grava a decisão na trilha.
 */
export async function selecionarPropostaVencedora(
  cotacaoId: string,
  propostaId: string,
  propostas: any[],
  descricao: string,
): Promise<void> {
  for (const p of propostas || []) {
    const id = String(p.id || '')
    if (!id) continue
    const status = String(p.status || '')
    if (id === propostaId) {
      if (status !== 'selecionada') {
        await pb.collection('cotacoes_propostas').update(id, { status: 'selecionada' })
      }
    } else if (status === 'selecionada') {
      await pb.collection('cotacoes_propostas').update(id, { status: 'em_analise' })
    }
  }
  await registrarEvento(cotacaoId, 'proposta_selecionada', descricao, { proposta_id: propostaId })
}

/**
 * Reenvia o convite ao fornecedor pelo SERVIDOR: grava `enviado_em` e a
 * trilha numa operação só.
 */
export async function reenviarConvite(cotacaoId: string, convite: any): Promise<any> {
  const r = await pb.send('/backend/v1/cotacoes/reenviar-convite', {
    method: 'POST',
    body: JSON.stringify({ cotacao_id: cotacaoId, convite_id: String(convite.id) }),
  })
  return r
}

/**
 * DECISÃO DA COTAÇÃO — portão do servidor.
 *
 * A tela NUNCA altera `status` por update direto: quem decide se a pessoa
 * pode aprovar, reprovar, solicitar alteração, cancelar ou enviar para
 * aprovação é o hook `/backend/v1/cotacoes/decidir`.
 */
export interface ResultadoDecisao {
  ok: boolean
  status: string
  acao: string
  email: { enviado: boolean; para: string }
  whatsapp: { enviado: boolean; motivo: string }
}

export type AcaoDecisao =
  | 'aprovar'
  | 'reprovar'
  | 'solicitar_alteracao'
  | 'cancelar'
  | 'enviar_aprovacao'

/**
 * DECISÃO POR ITEM — item c de 22/12/2026, com motivo POR ITEM (pendência 1).
 * ==========================================================================
 * A rota `/cotacoes/decidir-item` sempre aceitou `motivo` em cada item; a
 * tela é que mandava só a justificativa geral. Aqui o motivo viaja junto com
 * o item, então a trilha registra POR QUE aquele item específico foi
 * recusado — o que o aprovador escreveu no campo do próprio item.
 *
 * `itens` é `{ id, aprovacao, motivo? }[]`. Devolve o que o servidor
 * respondeu (`{ ok, itens, erros, avisados }`).
 */
export async function decidirItensCotacao(
  cotacaoId: string,
  itens: Array<{ id: string; aprovacao: 'aprovado' | 'reprovado' | 'pendente'; motivo?: string }>,
): Promise<any> {
  if (!cotacaoId) throw new Error('Informe a cotação.')
  if (!Array.isArray(itens) || !itens.length) throw new Error('Informe ao menos um item.')
  return pb.send('/backend/v1/cotacoes/decidir-item', {
    method: 'POST',
    body: { cotacao_id: cotacaoId, itens: itens },
  })
}

export async function decidirCotacao(
  cotacaoId: string,
  acao: AcaoDecisao,
  justificativa: string,
  notificarEmail: boolean,
): Promise<ResultadoDecisao> {
  return await pb.send('/backend/v1/cotacoes/decidir', {
    method: 'POST',
    body: JSON.stringify({
      cotacao_id: cotacaoId,
      acao: acao,
      justificativa: justificativa,
      notificar_email: !!notificarEmail,
    }),
  })
}

/** Rótulo da ação, para o botão e para o registro. */
export const ROTULO_ACAO: Record<string, string> = {
  aprovar: 'Aprovar',
  reprovar: 'Reprovar',
  solicitar_alteracao: 'Solicitar alteração',
  cancelar: 'Cancelar cotação',
  enviar_aprovacao: 'Enviar para aprovação',
}

/** Lista os fornecedores para o seletor (só os do tipo Fornecedor). */
export async function listarFornecedores(busca?: string): Promise<any[]> {
  const partes = ['tipo = "Fornecedor"', 'ativo = true']
  const t = String(busca || '').trim()
  if (t) partes.push('(nome ~ "' + t + '" || documento ~ "' + t + '")')
  try {
    return await pb.collection('parceiros').getFullList({
      filter: partes.join(' && '),
      sort: 'nome',
    })
  } catch (_) {
    return []
  }
}

/** URL pública de um anexo da cotação. */
export function urlAnexo(cotacao: any, nomeArquivo: string): string {
  try {
    return pb.files.getURL(cotacao, nomeArquivo)
  } catch (_) {
    return ''
  }
}
