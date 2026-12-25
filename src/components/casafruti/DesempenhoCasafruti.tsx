import { useEffect, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  RefreshCw,
  Database,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Percent,
  Receipt,
  ShoppingCart,
  Tag,
  X,
  Maximize2,
  Minimize2,
  ArrowLeft,
  SlidersHorizontal,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { DrilldownModal, type TrilhaItem } from '@/components/common/DrilldownModal'
import { CardsArrastaveis, CelulaCard } from '@/components/common/CardsArrastaveis'
import { EditorColunasCards, type ItemEditor } from '@/components/casafruti/EditorColunasCards'
import { DetalheGruposNovo } from '@/components/casafruti/DetalheGruposNovo'
import { BarraProgresso as BarraProgressoSistema } from '@/components/casafruti/BarraProgresso'
import { cn } from '@/lib/utils'

/**
 * DESEMPENHO CASAFRUTI — CARDS + DETALHE EM 3 NÍVEIS
 *
 * Origem: TGFCAB + TGFITE (Sankhya nativo, nenhuma tabela AD_*).
 *
 * REGRAS CONFERIDAS CONTRA AS SQLs OFICIAIS DO ERP:
 *  · TOPs de venda: 1101, 1154, 1156
 *  · Valor: SUM(VLRTOT) − SUM(VLRDESC), idêntico a VLRNOTA
 *  · Cupom = COUNT(NUNOTA); Ticket = valor ÷ cupons
 *  · Participação: valor do grupo ÷ total da lista × 100
 *  · Consolidado e grade = SÓ LOJAS; o CD fica em faixa própria
 */
interface Kpis {
  faturamento: number
  faturamento_aa: number
  faturamento_ma: number
  quantidade_kg: number
  preco_medio: number | null
  preco_ma: number | null
  cupons: number
  cupons_ma: number
  ticket_medio: number | null
  ticket_ma: number | null
  cmv_valor: number
  cmv_parcial: number | null
  /** R$ do CMV de M.A e A.A — item h (03/12/2026) */
  cmv_ma_valor: number | null
  cmv_aa_valor: number | null
  cmv_ma: number | null
  /** ITEM 2.1 — CMV do ANO anterior (para o canto direito do card) */
  cmv_aa: number | null
  cresc_aa: number | null
  cresc_ma: number | null
  /** ITEM 3.1 — cupons do ANO anterior, em VALOR (antes só existia a variação) */
  cupons_aa: number | null
  /** variação % dos cupons contra o ano anterior */
  cupons_var_aa: number | null
  cupons_var_ma: number | null
  /** ITENS 4.1 e 5.1 — ticket e preço do ANO anterior */
  ticket_aa: number | null
  preco_aa: number | null
  lojas: number
  cds: number
  escopo?: string
}

interface LojaDes {
  codemp: number
  loja: string
  tipo: string
  faturamento: number
  faturamento_aa: number | null
  faturamento_ma: number | null
  quantidade: number
  preco_medio: number | null
  preco_ma: number | null
  cupons: number
  cupons_ma: number | null
  ticket_medio: number | null
  ticket_ma: number | null
  custo: number
  cmv_parcial: number | null
  cmv_ma: number | null
  cresc_aa: number | null
  cresc_ma: number | null
}

interface GrupoDes {
  codgrupo: number
  grupo: string
  partic_mes?: number | null
  faturamento_mes: number
  faturamento_aa: number
  faturamento_ma: number
  var_aa: number | null
  var_ma: number | null
  cmv_mes: number | null
  cmv_aa: number | null
  cmv_ma: number | null
  cmv_var_aa: number | null
  cmv_var_ma: number | null
  cupons_mes: number
  cupons_aa: number
  cupons_ma: number
  cupons_var_aa: number | null
  cupons_var_ma: number | null
  ticket_mes: number | null
  ticket_aa: number | null
  ticket_ma: number | null
  ticket_var_aa: number | null
  ticket_var_ma: number | null
  preco_mes: number | null
  preco_aa: number | null
  preco_ma: number | null
  preco_var_aa: number | null
  preco_var_ma: number | null
  qtd_mes: number
  qtd_aa: number
  qtd_ma: number
}

interface CdResumo {
  faturamento: number
  cupons: number
  cmv_parcial: number | null
}

type TipoDetalhe = 'faturamento' | 'cmv' | 'cupons' | 'ticket' | 'preco'

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  /**
   * 1 CASA DECIMAL SEMPRE — GRADE (c), 18/12/2026.
   * `maximumFractionDigits: 1` sozinho DESCARTA a casa quando ela é zero:
   * 11.000.000 virava "R$ 11 Mi" em vez de "R$ 11,0 Mi". Fixando também o
   * mínimo, todo valor em milhões sai com uma casa.
   */
  if (abs >= 1_000_000)
    return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} Mi`
  if (abs >= 1_000)
    return `R$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return brl(v)
}
const num = (v?: number | null, dec = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const pctTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
const varTxt = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : (v >= 0 ? '+' : '') + v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'

// ============================================================================
// CACHE EM MEMÓRIA DO FRONT (28/11/2026)
//
// POR QUE ISTO EXISTE
// O dono reportou "carregamento muito lento" em todos os cards. A causa tem
// duas partes:
//   1. o backend (deploy de hooks bloqueado — o subgrupo custa uma chamada de
//      ~40-90 s por clique porque o hook novo que traz pai+filhos juntos não
//      está no ar);
//   2. cada abertura deixa de aproveitar o que já foi buscado.
//
// O item 2 eu resolvo aqui, sem depender de hook: guardo a resposta por
// (rota + ano + mês + tipo) e reaproveito. Abrir o mesmo card, voltar de
// nível ou fechar e reabrir passa a ser instantâneo.
//
// TTL de 10 min: dentro de um mês fechado o valor não muda; no mês corrente
// 10 min é um intervalo honesto (a base do ERP muda ao longo do dia, e o
// backend já tem seu próprio cache de 12 h).
// ============================================================================
/**
 * CACHE EM DUAS CAMADAS — 28/11/2026
 * ==================================
 * PEDIDO DO DONO: "redefinir estratégia de carregamento e cache" nos 5 cards.
 *
 * O gargalo é o ERP: cada recorte custa 40-170 s. Sem o hook bloqueado não há
 * como acelerar a consulta. O que dá para fazer é NUNCA pagar duas vezes pelo
 * mesmo recorte:
 *
 *  1. MEMÓRIA (Map) — instantâneo dentro da mesma sessão da tela.
 *  2. localStorage — sobrevive a F5 e a fechar/abrir a aba. Antes, recarregar
 *     a página jogava tudo fora e o usuário pagava os 109 s outra vez.
 *
 * TTL de 6 h: o dado é de mês fechado e o backend já cacheia 12 h — se ele
 * considera válido, o front não tem motivo para descartar antes.
 * "Recalcular" limpa OS DOIS níveis e força o backend.
 *
 * Só grava resposta COM DADO: cachear vazio travaria a tela em "0 itens".
 */
const TTL_CACHE_MS = 6 * 60 * 60 * 1000
const PREFIXO_LS = 'casafruti_cache_v1:'
const cacheFront = new Map<string, { em: number; dados: any }>()

function lerLocal(url: string): { em: number; dados: any } | null {
  try {
    const bruto = window.localStorage.getItem(PREFIXO_LS + url)
    if (!bruto) return null
    const obj = JSON.parse(bruto)
    if (!obj || typeof obj.em !== 'number' || !obj.dados) return null
    if (Date.now() - obj.em > TTL_CACHE_MS) {
      window.localStorage.removeItem(PREFIXO_LS + url)
      return null
    }
    return obj
  } catch (_) {
    return null
  }
}

/**
 * CACHE LOCAL COM TETO — 22/12/2026.
 * ===================================
 * DEFEITO MEDIDO: a chave é `PREFIXO_LS + url`, e a URL carrega ano, mês,
 * nível, tipo e grupo. Cada combinação visitada vira uma chave nova com o
 * payload INTEIRO. A expiração só apaga a URL que foi consultada de novo —
 * nada varria o acumulado. Com meses de uso, o localStorage encheu e o
 * LOGIN passou a falhar com "setItem ... exceeded the quota", porque é o
 * login que grava `pocketbase_auth` no mesmo storage.
 *
 * AGORA, três freios:
 *  1. `MAX_CHAVES_CACHE`: no máximo 24 chaves desta família (4 URLs × 6
 *     combinações é o que a tela realmente usa). Ao passar, as mais ANTIGAS
 *     saem.
 *  2. `MAX_KB_CACHE`: teto de 1,5 MB somando a família inteira.
 *  3. Gravação que falha por quota purga esta família e tenta de novo; se
 *     ainda não couber, simplesmente não grava — o cache de memória serve a
 *     sessão e a próxima visita recarrega do backend.
 *
 * O cache é conveniência (evita 109 s de recálculo), NUNCA a fonte da
 * verdade: perder tudo aqui custa uma recarga, perder credencial custa o
 * acesso do usuário.
 */
const MAX_CHAVES_CACHE = 24
const MAX_KB_CACHE = 1536

function chavesDoCache(): Array<{ k: string; em: number; bytes: number }> {
  const out: Array<{ k: string; em: number; bytes: number }> = []
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i) || ''
      if (k.indexOf(PREFIXO_LS) !== 0) continue
      const v = window.localStorage.getItem(k) || ''
      let em = 0
      try {
        em = Number(JSON.parse(v)?.em) || 0
      } catch (_lixo) {
        /* entrada ilegível conta como a mais antiga: será a primeira a sair */
      }
      out.push({ k, em, bytes: (k.length + v.length) * 2 })
    }
  } catch (_) {
    /* storage inacessível */
  }
  return out
}

/** mantém a família dentro dos dois tetos, começando pelas mais antigas */
function podarCacheLocal() {
  try {
    const atuais = chavesDoCache()
    let kb = atuais.reduce((s, x) => s + x.bytes, 0) / 1024
    if (atuais.length <= MAX_CHAVES_CACHE && kb <= MAX_KB_CACHE) return
    // mais antigas primeiro
    atuais.sort((a, b) => a.em - b.em)
    let i = 0
    while (i < atuais.length && (atuais.length - i > MAX_CHAVES_CACHE || kb > MAX_KB_CACHE)) {
      window.localStorage.removeItem(atuais[i].k)
      kb -= atuais[i].bytes / 1024
      i++
    }
  } catch (_) {
    /* sem storage: nada a podar */
  }
}

function gravarLocal(url: string, em: number, dados: any) {
  const chave = PREFIXO_LS + url
  const valor = JSON.stringify({ em, dados })
  /** acima de ~2 MB uma única entrada já basta para estourar: não grava */
  if ((chave.length + valor.length) * 2 > MAX_KB_CACHE * 1024) return
  try {
    podarCacheLocal()
    window.localStorage.setItem(chave, valor)
  } catch (_) {
    /**
     * QUOTA: libera a família inteira e tenta mais uma vez. Se ainda não
     * couber, desiste em silêncio — o cache de memória cobre a sessão.
     */
    try {
      for (const c of chavesDoCache()) window.localStorage.removeItem(c.k)
      window.localStorage.setItem(chave, valor)
    } catch (_2) {
      /* sem espaço: a próxima carga vai ao backend */
    }
  }
}

function buscarComCache(url: string): Promise<any> {
  const agora = Date.now()

  const emMemoria = cacheFront.get(url)
  if (emMemoria && agora - emMemoria.em < TTL_CACHE_MS) {
    return Promise.resolve(emMemoria.dados)
  }

  const doDisco = lerLocal(url)
  if (doDisco) {
    cacheFront.set(url, doDisco)
    return Promise.resolve(doDisco.dados)
  }

  return tentarComCache(url).then((dados: any) => {
    const temDado =
      dados && ((dados.grupos && dados.grupos.length) || (dados.produtos && dados.produtos.length))
    if (temDado) {
      cacheFront.set(url, { em: agora, dados })
      gravarLocal(url, agora, dados)
    }
    return dados
  })
}

/**
 * RETRY QUE TRANSFORMA LENTIDÃO EM INSTANTÂNEO — 28/11/2026
 * ==========================================================
 * MEDIDO na produção (grupos-arvore, nov/2026):
 *
 *   1ª chamada `tipo=cupons`          → 90,4 s · cache hit FALSE
 *   2ª chamada igual                  →  0,0 s · cache hit TRUE (idade 8 min)
 *   1ª chamada `nivel=filho&pai=10000`→ 100,5 s · cache hit FALSE
 *   2ª chamada igual                  →  0,0 s · cache hit TRUE (idade 7 min)
 *
 * A consulta é lenta, mas a rota GRAVA O CACHE NO BACKEND ANTES de responder
 * — então a primeira tentativa aquece mesmo quando o proxy corta a conexão em
 * ~15 s. A segunda volta do cache em milissegundos.
 *
 * Sem retry o usuário via "Something went wrong" ou esperava 100 s. Com ele,
 * a primeira abertura mostra a barra e depois TUDO é instantâneo — inclusive
 * os outros tipos (cupons, ticket, preço, cmv), porque cada um aquece a sua
 * própria chave.
 *
 * 3 tentativas com espera curta: 1ª aquece, 2ª costuma pegar o cache.
 */
const esperaMs = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function tentarComCache(url: string): Promise<any> {
  let ultimo: any = null
  for (let i = 0; i < 3; i++) {
    try {
      return await pb.send(url, { method: 'GET' })
    } catch (e: any) {
      ultimo = e
      await esperaMs(i === 0 ? 2000 : 1000)
    }
  }
  throw ultimo
}

/**
 * PRÉ-AQUECIMENTO EM SEGUNDO PLANO — 28/11/2026
 * ==============================================
 * Cada tipo (faturamento, cupons, ticket, preço, cmv) tem a SUA chave de cache
 * no backend. Sem pré-aquecer, o dono abria "cupons" e pagava 90 s naquele
 * momento.
 *
 * Aqui, ao carregar o card de faturamento, os outros quatro são disparados em
 * sequência no fundo. Eles podem estourar por tempo — e não importa: a rota
 * grava o cache antes de responder, então quando o dono clicar, o dado estará
 * pronto e a resposta vem em milissegundos.
 *
 * `aguardando` evita disparar duas vezes o mesmo tipo.
 */
const aquecendo = new Set<string>()

export function preAquecerGrupos(ano: number, mes: number) {
  const tipos = ['faturamento', 'cupons', 'ticket', 'preco', 'cmv']
  ;(async () => {
    // nível PAI de todos os tipos
    for (const tp of tipos) {
      const url = `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=pai&tipo=${tp}`
      if (aquecendo.has(url)) continue
      aquecendo.add(url)
      try {
        await pb.send(url, { method: 'GET' })
      } catch (_) {
        // estourou por tempo: o backend já gravou o cache, é o que importa
      }
    }
    const houve = Array.from(aquecendo).some((u) => u.indexOf(String(ano)) >= 0)
    if (houve) {
      const chaves: string[] = []
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i)
        if (k && k.indexOf(PREFIXO_LS) === 0 && k.indexOf('nivel=pai') >= 0) chaves.push(k)
      }
      // os URLs aquecidos passam a valer para o clique (memória já tem o Map)
    }
  })()
}

/**
 * ATUALIZAR CUSTO AGORA — 29/11/2026
 * ==================================
 * O custo do CMV é TGFCUS.CUSSEMICM (custo médio SEM ICMS), que é exatamente
 * o que `CFSA_GET_CUS_MED_SEM_ICMS` devolve — validado em 180 comparações
 * (20 produtos x 3 datas x 3 empresas), 180 idênticas.
 *
 * Essa carga não pode viver no clique do card: são ~96 mil linhas por empresa.
 * Ela acontece aqui (ou no cron das 05:10) e a tela só LÊ depois.
 *
 * Roda empresa por empresa porque cada chamada tem orçamento de tempo; se
 * estourar, o que já entrou fica gravado e a próxima chamada continua — o
 * índice único (codprod, codemp, data_ref) impede duplicar.
 */
/*
 * carregarCustoAgora — MELHORADO EM 16/12/2026 (aprovado pelo dono)
 * ==================================================================
 * O que faz: para cada loja pede `?custo=carga` (busca o CUSSEMICM no TGFCUS
 * e grava em `casafruti_custo`) e, em seguida, `?cmv=carga` (cruza a
 * quantidade vendida com o custo recem-gravado e regrava `casafruti_cmv_grupo`).
 *
 * AS QUATRO MELHORIAS APROVADAS
 * -----------------------------
 * 1) O CONTADOR NAO MENTE MAIS. Antes, o `catch` fazia `feitas++`, entao uma
 *    loja que falhava era contada como concluida e a tela dizia "11/11".
 *    Agora `feitas` conta so sucesso, e as lojas que falharam sao devolvidas
 *    em `falhas` para a tela poder dizer QUAIS.
 *
 * 2) LOTES EM PARALELO. Antes eram 22 chamadas em serie (11 lojas x 2). Duas
 *    lojas por vez cortam o tempo quase pela metade sem afogar o PocketBase.
 *    Nao uso mais que 2: cada `?custo=carga` ja e uma consulta pesada no ERP,
 *    e paralelismo demais foi o que saturou o banco em 16/12.
 *
 * 3) PULA O `?cmv=carga` QUANDO NAO HOUVE CUSTO. Se a loja nao gravou nenhuma
 *    linha de custo, recalcular o CMV dela e trabalho sem efeito: o CMV le o
 *    custo que acabou de nao existir. Antes rodava sempre.
 *
 * 4) DIZ O QUE FICOU PENDENTE. O `?custo=carga` tem orcamento de tempo (45 s);
 *    o que nao couber fica para a proxima. Antes a tela dizia "100%" e o dono
 *    nao tinha como saber que faltava dado. Agora a mensagem final informa
 *    quantas lojas ficaram pendentes.
 */

/** quantas lojas processar em paralelo (cada uma e uma consulta pesada no ERP) */
const CUSTO_LOTE = 2

export async function carregarCustoAgora(
  empresas: number[],
  ano: number,
  mes: number,
  aoProgresso?: (feitas: number, total: number, msg: string) => void,
): Promise<{
  gravadas: number
  empresas: number
  falhas: number[]
  pendentes: number[]
}> {
  let gravadas = 0
  let feitas = 0
  const falhas: number[] = []
  /** lojas que responderam 200 mas sem gravar linha — o custo pode ter ficado pendente */
  const pendentes: number[] = []

  for (let i = 0; i < empresas.length; i += CUSTO_LOTE) {
    const lote = empresas.slice(i, i + CUSTO_LOTE)

    /* (2) duas lojas por vez */
    const resCusto = await Promise.all(
      lote.map(async (emp) => {
        try {
          const r = (await pb.send(
            `/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=${emp}&orcamento=45`,
            { method: 'GET' },
          )) as any
          return { emp, ok: true, gravadas: Number(r?.gravadas || 0) }
        } catch (_e: any) {
          return { emp, ok: false, gravadas: 0 }
        }
      }),
    )

    for (const rc of resCusto) {
      /* (1) so conta como feita quem realmente gravou */
      if (rc.ok) {
        gravadas += rc.gravadas
        feitas++
        if (rc.gravadas === 0) pendentes.push(rc.emp)
        aoProgresso?.(
          feitas,
          empresas.length,
          `${feitas}/${empresas.length} empresas · ${gravadas} linhas`,
        )
      } else {
        falhas.push(rc.emp)
        aoProgresso?.(feitas, empresas.length, `empresa ${rc.emp} falhou`)
      }
    }

    /* (3) o CMV so para as lojas que trouxeram custo */
    const comCusto = resCusto.filter((rc) => rc.ok && rc.gravadas > 0).map((rc) => rc.emp)
    for (const emp of comCusto) {
      try {
        await pb.send(
          `/backend/v1/casafruti/grupos-arvore?cmv=carga&empresa=${emp}&ano=${ano}&mes=${mes}`,
          { method: 'GET' },
        )
      } catch (_e) {
        /* uma loja que falhe no CMV nao impede as outras */
      }
    }
  }

  return { gravadas, empresas: feitas, falhas, pendentes }
}

/** limpa o cache das DUAS camadas — usado pelo botão "Recalcular" */
export function limparCacheCasafruti() {
  cacheFront.clear()
  try {
    const alvos: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k && k.indexOf(PREFIXO_LS) === 0) alvos.push(k)
    }
    for (const k of alvos) window.localStorage.removeItem(k)
  } catch (_) {
    // localStorage indisponível (modo privado): memória já foi limpa acima
  }
}

/**
 * ROTULO DO CARD — item 4 do dono, 17/12/2026
 * ==========================================
 * O DONO: "aba para editar nome e posição dos cards/indicadores".
 *
 * O `CardsArrastaveis` sempre guardou so a ORDEM. Para permitir renomear sem
 * quebrar o array que ja esta gravado, o mapa de nomes vive numa chave ao
 * lado: `ordem-cards:<email>@<chave>:rotulos`.
 *
 * Sem nome salvo, devolve o titulo do codigo — quem nunca renomeou nao ve
 * diferenca nenhuma.
 */
function rotuloDoCard(id: string, titulo: string): string {
  try {
    const u = (window as any).__pgeUserEmail
    let quem = 'anon'
    if (u) quem = String(u).toLowerCase()
    else {
      const bruto = localStorage.getItem('pocketbase_auth')
      if (bruto) {
        const j = JSON.parse(bruto)
        const e = j?.model?.email || j?.record?.email
        if (e) quem = String(e).toLowerCase()
      }
    }
    const mapa = JSON.parse(
      localStorage.getItem('ordem-cards:' + quem + '@casafruti-todos-cards:rotulos') || '{}',
    )
    const v = mapa[id]
    return v && String(v).trim() ? String(v).trim() : titulo
  } catch (_) {
    return titulo
  }
}

/** Card do topo: altura uniforme, sem corte. */
function Card({
  titulo,
  valor,
  sub,
  subValor,
  sufixoVar = '%',
  variacao,
  ma,
  varMA,
  aa,
  varAA,
  subMA,
  subAA,
  icon: Icon,
  cor,
  onClick,
}: {
  titulo: string
  valor: string
  sub?: string
  /**
   * R$ equivalente do indicador, exibido ABAIXO do % em fonte menor —
   * itens f e h do dono (03/12/2026): "exibir abaixo de % CMV Mês com fonte
   * menor o R$ CMV Mês", e o mesmo no M.A e no A.A.
   */
  subValor?: string | null
  /** variação em PONTOS PERCENTUAIS (CMV) em vez de % relativo */
  sufixoVar?: string
  variacao?: number | null
  /** R$ do M.A / do A.A — fonte menor abaixo do percentual */
  subMA?: string | null
  subAA?: string | null
  /** valor do MÊS ANTERIOR formatado — canto inferior esquerdo (itens 1.1..5.1) */
  ma?: string | null
  /** variação % contra o mês anterior */
  varMA?: number | null
  /** valor do ANO ANTERIOR formatado — canto inferior direito */
  aa?: string | null
  /** variação % contra o ano anterior */
  varAA?: number | null
  icon: any
  cor: string
  onClick?: () => void
}) {
  const Tag2 = (onClick ? 'button' : 'div') as any
  const positivo = variacao !== null && variacao !== undefined && variacao >= 0
  return (
    <Tag2
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        /**
         * ITEM 0 — LARGURA E ALTURA IGUAIS NOS 12 CARDS (30/11/2026)
         *
         * O dono: "a largura dos cards KPI deve ficar igual à largura dos
         * cards consumo, despesas... para que todos os 12 tenham mesmo
         * tamanho".
         *
         * `w-full` faltava. Sem ele, um `<button>` encolhe até o conteúdo
         * (o `h-full` só resolve altura). Os cards operacionais já tinham
         * `w-full`, e era por isso que só os KPI ficavam mais estreitos.
         *
         * `min-w-0` evita que um número longo empurre a coluna do grid.
         */
        'w-full min-w-0 bg-white rounded-xl border p-3 h-full min-h-[128px] flex flex-col text-left',
        onClick && 'hover:shadow-md hover:border-gray-300 transition-all cursor-pointer',
      )}
      style={{ borderColor: '#e5e7eb' }}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-gray-500 leading-tight min-w-0">
          {titulo}
        </div>
        <span
          className="inline-flex items-center justify-center h-6 w-6 rounded-md shrink-0"
          style={{ background: cor + '18', color: cor }}
        >
          <Icon className="h-3 w-3" />
        </span>
      </div>
      <div className="flex-1 flex flex-col justify-center mt-1">
        <div className="text-[15px] font-bold text-gray-900 tabular-nums leading-tight break-words w-full">
          {valor}
        </div>
        {/**
         * R$ ABAIXO DO % — itens f e h (03/12/2026)
         * "% CMV Mês" em cima e "R$ CMV Mês" logo abaixo, em fonte menor.
         * O percentual é o indicador de decisão; o R$ diz o tamanho do
         * problema. Sem ele, 49% num mês de R$ 5 Mi e num de R$ 18 Mi
         * parecem a mesma coisa.
         */}
        {subValor && (
          <div className="text-[9.5px] font-semibold text-gray-500 tabular-nums leading-none mt-0.5">
            {subValor}
          </div>
        )}
      </div>
      {/*
        ITENS 1.1, 2.1, 3.1, 4.1 e 5.1 (28/11/2026) — RODAPÉ DO CARD
        "deve exibir R$ e % do m.a no canto inferior esquerdo e do a.a no canto
         inferior direito"

        ANTES: uma linha só com a variação e um texto solto de M.A no meio.
        AGORA: dois blocos ancorados nos cantos — M.A à esquerda, A.A à direita,
        cada um com o VALOR e a % contra ele. O `sub` continua disponível para
        quando o chamador quiser algo extra, mas não é mais o M.A.
      */}
      <div
        className="mt-1 pt-1.5 border-t grid grid-cols-2 gap-1 text-[9px] leading-tight"
        style={{ borderColor: '#f3f4f6' }}
      >
        <div className="text-left min-w-0">
          <div className="text-gray-400 uppercase tracking-wide text-[7.5px] font-semibold leading-none">
            M.A
          </div>
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {ma || '—'}
          </div>
          {/**
           * R$ DO M.A EM FONTE MENOR — item h (03/12/2026)
           * "insira abaixo do indicador com fonte menor o valor
           * correspondente a R$ CMV M.A".
           */}
          {subMA && (
            <div className="tabular-nums text-gray-400 text-[7.5px] leading-none mt-0.5 truncate">
              {subMA}
            </div>
          )}
          <div
            className="tabular-nums font-semibold text-[8.5px] leading-none mt-0.5 whitespace-nowrap"
            style={{
              color:
                varMA === null || varMA === undefined
                  ? '#9ca3af'
                  : varMA >= 0
                    ? '#047857'
                    : '#b91c1c',
            }}
          >
            {varMA === null || varMA === undefined
              ? ''
              : (varMA >= 0 ? '+' : '') +
                varMA.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) +
                sufixoVar}
          </div>
        </div>
        <div className="text-right min-w-0">
          <div className="text-gray-400 uppercase tracking-wide text-[7.5px] font-semibold leading-none">
            A.A
          </div>
          {/*
            BUG CORRIGIDO 28/11/2026 — "card sem os valores/% do a.a"
            Os dados sempre vieram no payload; o que faltava era ESPAÇO.
            O card tem ~1/5 da largura e o valor + % na mesma linha empurrava
            a % para fora do card, escondendo o A.A. Agora empilha:
            rótulo → valor → %.
          */}
          <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
            {aa || '—'}
          </div>
          {/**
           * R$ DO A.A EM FONTE MENOR — item h (03/12/2026)
           * espelho do M.A: o R$ do ano anterior logo abaixo do percentual.
           */}
          {subAA && (
            <div className="tabular-nums text-gray-400 text-[7.5px] leading-none mt-0.5 truncate">
              {subAA}
            </div>
          )}
          <div
            className="tabular-nums font-semibold text-[8.5px] leading-none mt-0.5 whitespace-nowrap"
            style={{
              color:
                varAA === null || varAA === undefined
                  ? '#9ca3af'
                  : varAA >= 0
                    ? '#047857'
                    : '#b91c1c',
            }}
          >
            {varAA === null || varAA === undefined
              ? ''
              : (varAA >= 0 ? '+' : '') +
                varAA.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) +
                sufixoVar}
          </div>
        </div>
      </div>
    </Tag2>
  )
}

export function DesempenhoCasafruti({
  ano,
  mes,
  CardPerdasSlot,
  CardConsumoSlot,
  CardInventarioSlot,
  CardEstoqueSlot,
  CardDespesasSlot,
  CardInvestimentosSlot,
  CardFluxoSlot,
}: {
  ano: number
  mes: number
  /**
   * Cards operacionais como SLOTS nomeados — 30/11/2026
   *
   * Antes vinham como um único `cardsExtra: ReactNode` (um Fragment) e eu
   * tentava acessá-los por índice (`cardsExtra[i]`). Fragment não tem índice:
   * todo acesso devolvia `undefined` e, com o guarda `cardsExtra[i] ? ... : null`,
   * TODOS os 7 cards sumiram da tela.
   *
   * Agora cada card tem sua prop. É explícito, tipado, e não depende da ordem
   * em que o chamador os declarou.
   */
  CardPerdasSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardConsumoSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardInventarioSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardEstoqueSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardDespesasSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardInvestimentosSlot?: React.ComponentType<{ ano: number; mes: number }>
  CardFluxoSlot?: React.ComponentType<{ ano: number; mes: number }>
}) {
  /** ITEM 4 — 17/12/2026: editor central de colunas e de cards */
  const [editorAberto, setEditorAberto] = useState(false)
  // estado do botão "Atualizar custo agora" (29/11/2026)
  const [custoRodando, setCustoRodando] = useState(false)
  const [custoPct, setCustoPct] = useState(0)
  const [custoMsg, setCustoMsg] = useState('')

  /**
   * PROGRESSO REAL DO RECALCULAR — 16/12/2026 (TAREFA LINKS, autorizada)
   * ===================================================================
   * O DONO: "exibir barra de progressao real do recalculo/atualizacao somente
   * durante a execucao com % de evolucao dentro da barra".
   *
   * ANTES: `Recalcular` chamava `carregar(true)` e o componente mostrava
   * `segundos` com `% = segundos/75` — um numero INVENTADO. Passava de 100%
   * mesmo faltando metade do trabalho, e travava em 95% (o `Math.min(95, ...)`).
   *
   * AGORA: o backend grava o andamento em `sankhya_cache` (chave
   * `casafruti_des_prog_<ano>_<mes>`) em cada uma das suas 8 consultas ao ERP,
   * e este efeito le essa chave a cada 700 ms enquanto o recalculo roda.
   * O % que aparece na barra e o trabalho REAL que a rota ja concluiu.
   */
  const [recalcRodando, setRecalcRodando] = useState(false)
  const [recalcPct, setRecalcPct] = useState(0)
  const [recalcEtapa, setRecalcEtapa] = useState('')

  useEffect(() => {
    if (!recalcRodando) return
    let vivo = true
    const ler = async () => {
      try {
        const r = (await pb.send(
          `/api/collections/sankhya_cache/records?filter=${encodeURIComponent(
            `chave='casafruti_des_prog_${ano}_${mes}'`,
          )}&perPage=1`,
          { method: 'GET' },
        )) as any
        const reg = r?.items?.[0]
        if (!vivo || !reg) return
        let p: any = {}
        try {
          p = JSON.parse(reg.payload || '{}')
        } catch (_) {
          /* payload corrompido: segue sem progresso, o recalculo nao para */
        }
        if (typeof p.pct === 'number') {
          /* nunca anda para tras: a rota grava em ordem crescente */
          setRecalcPct((prev) => Math.max(prev, Math.min(99, p.pct)))
        }
        if (p.etapa) setRecalcEtapa(String(p.etapa))
      } catch (_) {
        /* leitura de progresso e best-effort: nunca derruba o recalculo */
      }
    }
    void ler()
    const t = setInterval(() => void ler(), 700)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [recalcRodando, ano, mes])

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<any>(null)
  const [detalhe, setDetalhe] = useState<TipoDetalhe | null>(null)
  const [segundos, setSegundos] = useState(0)

  const carregar = async (forcar = false) => {
    setCarregando(true)
    setErro('')
    /* o `&progresso=1` faz a rota gravar as etapas; só no Recalcular */
    if (forcar) {
      setRecalcRodando(true)
      setRecalcPct(0)
      setRecalcEtapa('iniciando…')
    }
    try {
      const url = `/backend/v1/casafruti/desempenho?ano=${ano}&mes=${mes}${
        forcar ? '&forcar=1&progresso=1' : ''
      }`
      // "Recalcular" descarta as DUAS camadas (memória e disco)
      if (forcar) limparCacheCasafruti()
      const r = await buscarComCache(url)
      setDados(r)
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
      setRecalcRodando(false)
      setRecalcPct(100)
    }
  }

  useEffect(() => {
    void carregar()
    // PRÉ-AQUECE os 5 tipos de grupo em segundo plano. Quando o dono clicar
    // num card, aquele nível já está em cache no backend e responde em ms.
    preAquecerGrupos(ano, mes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano, mes])

  /**
   * ATUALIZAR CUSTO AGORA — 29/11/2026
   *
   * O custo do CMV (TGFCUS.CUSSEMICM, o mesmo valor que a função
   * `CFSA_GET_CUS_MED_SEM_ICMS` devolve — validado em 180 comparações) é
   * carregado para a tabela `casafruti_custo`, uma linha por
   * (produto, empresa, data). O cron faz isso às 05:10; este botão faz na hora.
   *
   * Roda empresa por empresa e mostra o progresso: cada uma leva alguns
   * segundos e o navegador não pode esperar todas de uma vez.
   */
  const atualizarCustoAgora = async () => {
    if (custoRodando) return
    setCustoRodando(true)
    setCustoPct(0)
    setCustoMsg('iniciando…')
    try {
      const lista = (lojas || []).map((l) => Number(l.codemp)).filter((x) => x > 0)
      const alvos = lista.length ? lista : [1]
      /*
       * `carregarCustoAgora` ja faz os DOIS passos (custo e, por loja, o CMV
       * dela) — o laco de CMV que ficava aqui foi removido em 16/12/2026 para
       * nao recalcular tudo duas vezes.
       */
      const r = await carregarCustoAgora(alvos, ano, mes, (feitas, total, msg) => {
        setCustoPct(Math.round((feitas / total) * 100))
        setCustoMsg(msg)
      })
      /* (4) diz o que ficou de fora, em vez de anunciar 100% e calar */
      const partes: string[] = [`${r.gravadas} linhas de custo`]
      if (r.falhas.length)
        partes.push(`${r.falhas.length} loja(s) falharam: ${r.falhas.join(', ')}`)
      if (r.pendentes.length)
        partes.push(
          `${r.pendentes.length} sem linha nova (custo em dia ou orcamento esgotado): ${r.pendentes.join(', ')}`,
        )
      setCustoMsg(partes.join(' · '))
      setCustoPct(100)
      // o CMV passa a ler a tabela nova: descarta o cache e recalcula
      cacheFront.clear()
      await carregar(true)
    } catch (e: any) {
      setCustoMsg('falhou: ' + String(e?.message || e).slice(0, 60))
    } finally {
      setCustoRodando(false)
    }
  }

  // cronômetro do carregamento dos cards
  useEffect(() => {
    if (!carregando) {
      setSegundos(0)
      return
    }
    const i = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - i) / 1000)), 250)
    return () => clearInterval(t)
  }, [carregando])

  const k: Kpis | null = dados?.kpis || null
  const cd: CdResumo | null = dados?.cd_resumo || null
  const lojas: LojaDes[] = (dados?.lojas || []).filter((l: LojaDes) => l.tipo === 'LOJA')

  const tot = lojas.reduce(
    (a, l) => {
      a.fat += l.faturamento || 0
      a.fatAA += l.faturamento_aa || 0
      a.fatMA += l.faturamento_ma || 0
      a.cup += l.cupons || 0
      a.cupMA += l.cupons_ma || 0
      a.custo += l.custo || 0
      return a
    },
    { fat: 0, fatAA: 0, fatMA: 0, cup: 0, cupMA: 0, custo: 0 },
  )
  const totCmv = tot.fat ? (tot.custo / tot.fat) * 100 : null
  const totTicket = tot.cup ? tot.fat / tot.cup : null
  const totTicketMA = tot.cupMA ? tot.fatMA / tot.cupMA : null
  const totVarMA = tot.fatMA ? ((tot.fat - tot.fatMA) / tot.fatMA) * 100 : null
  const totVarAA = tot.fatAA ? ((tot.fat - tot.fatAA) / tot.fatAA) * 100 : null
  const totVarCF = tot.cupMA ? ((tot.cup - tot.cupMA) / tot.cupMA) * 100 : null

  const varColor = (v: number | null) =>
    v === null || v === undefined ? '#9ca3af' : v >= 0 ? '#047857' : '#b91c1c'

  return (
    <div className="space-y-3">
      {/*
        BARRA DE PROGRESSO REAL — bloco próprio, 16/12/2026
        ===================================================
        O DONO: "ao clicar/rodar o link Recalcular não está funcionando e não
        exibe barra de progressão real".

        CAUSA MEDIDA: a barra estava dentro de `{carregando && !dados ? ...}`.
        `!dados` só é verdadeiro no PRIMEIRO carregamento. Ao clicar em
        Recalcular, `dados` já existe — a condição é falsa e a barra nem entra
        no DOM. O backend grava o progresso corretamente (medi:
        `{"pct":90,"etapa":"quantidade do ano anterior"}` na chave
        `casafruti_des_prog_2026_12`), só o front não mostrava.

        AGORA: este bloco existe sempre que há carga em andamento — primeira
        abertura OU recálculo. O conteúdo abaixo continua visível durante o
        recálculo (o dono vê o número anterior enquanto o novo é calculado,
        em vez de tela em branco).
      */}
      {carregando && (
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 text-gray-600 text-[12px] font-semibold">
              <Loader2 className="h-4 w-4 animate-spin" />
              {dados
                ? 'Recalculando o desempenho das lojas…'
                : 'Calculando o desempenho das lojas…'}
            </div>
            {/*
              PROGRESSO REAL — 16/12/2026. Antes: `segundos/75`, um numero
              inventado que passava de 100% e travava em 95%. Agora: o % vem da
              rota, etapa por etapa (faturamento, quantidade, comparativos…).
              `segundos` fica ao lado só como tempo decorrido, sem fingir ser %.
            */}
            <span className="text-[10.5px] text-gray-500 tabular-nums">
              {recalcRodando
                ? `${Math.min(99, recalcPct)}%${recalcEtapa ? ' · ' + recalcEtapa : ''}`
                : `${segundos}s`}
            </span>
          </div>
          <div
            className="relative h-4 w-full rounded-full overflow-hidden"
            style={{ background: '#e5e7eb' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300 flex items-center justify-center"
              style={{
                width: Math.max(8, Math.min(99, recalcPct)) + '%',
                background: '#14532d',
              }}
            >
              <span className="text-[9.5px] font-bold text-white tabular-nums">
                {Math.min(99, recalcPct)}%
              </span>
            </div>
          </div>
          <div className="mt-1.5 text-[10px] text-gray-400">
            Lendo TGFCAB + TGFITE e calculando os 5 indicadores. A primeira abertura do mês leva ~1
            min; depois fica em cache e abre na hora.
          </div>
        </div>
      )}

      {erro && !dados ? (
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: '#fecaca' }}>
          <div className="flex items-start gap-2 text-[12px] text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Desempenho Casafruti: {erro}</span>
          </div>
        </div>
      ) : (
        k && (
          <CardsArrastaveis
            chave="casafruti-todos-cards"
            ids={[
              'faturamento',
              'cmv',
              'cupons',
              'ticket',
              'preco',
              'perdas',
              'consumo',
              'inventario',
              'estoques',
              'despesas',
              'investimentos',
              'fluxo',
            ]}
            /**
             * `auto-rows-fr` — ITEM 0 (30/11/2026)
             *
             * `items-stretch` sozinho não iguala as ALTURAS entre linhas: cada
             * linha do grid tem a altura do seu card mais alto. No print, a
             * linha 1 (KPIs, com M.A/A.A) ficou mais alta que a linha 2.
             *
             * `auto-rows-fr` força TODAS as linhas a terem a mesma fração de
             * altura, então os 12 cards ficam do mesmo tamanho nas 2 linhas.
             */
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 auto-rows-fr gap-2.5 items-stretch"
          >
            <CelulaCard id="faturamento" grade="casafruti-todos-cards">
              <Card
                titulo={rotuloDoCard('faturamento', 'Faturamento')}
                valor={brlMil(k.faturamento)}
                ma={brlMil(k.faturamento_ma)}
                varMA={k.cresc_ma}
                aa={brlMil(k.faturamento_aa)}
                varAA={k.cresc_aa}
                icon={DollarSign}
                cor="#14532d"
                onClick={() => setDetalhe('faturamento')}
              />
            </CelulaCard>
            <CelulaCard id="cmv" grade="casafruti-todos-cards">
              {/**
               * CARD CMV — itens f, h e 6a (03/12/2026)
               * =======================================
               * O DONO: "exibir % CMV Mês; abaixo, com fonte menor, R$ CMV
               * Mês; canto inferior direito % CMV A.A e variação em p.p;
               * canto inferior esquerdo % CMV M.A e variação em p.p".
               *
               * MUDANÇAS
               *  · `subValor` → R$ CMV Mês abaixo do percentual principal
               *  · `subMA` / `subAA` → R$ do M.A e do A.A em fonte menor
               *  · `sufixoVar=' pp'` → variação em PONTOS PERCENTUAIS
               *
               * POR QUE pp: CMV é taxa. Ir de 49% para 51% é +2 pontos
               * percentuais. Calcular como % relativo ((51-49)/49 = +4,1%)
               * infla a leitura e mistura duas grandezas na mesma coluna.
               * O M.A/A.A do rodapé do nível 1 já usa p.p.
               */}
              <Card
                titulo={rotuloDoCard('cmv', 'CMV')}
                valor={pctTxt(k.cmv_parcial)}
                subValor={brlMil(k.cmv_valor)}
                sufixoVar=" pp"
                ma={pctTxt(k.cmv_ma)}
                subMA={brlMil(k.cmv_ma_valor)}
                varMA={
                  k.cmv_ma !== null && k.cmv_ma !== undefined && k.cmv_parcial !== null
                    ? k.cmv_parcial - k.cmv_ma
                    : null
                }
                aa={pctTxt(k.cmv_aa)}
                subAA={brlMil(k.cmv_aa_valor)}
                varAA={
                  k.cmv_aa !== null && k.cmv_aa !== undefined && k.cmv_parcial !== null
                    ? k.cmv_parcial - k.cmv_aa
                    : null
                }
                icon={Percent}
                cor="#b45309"
                onClick={() => setDetalhe('cmv')}
              />
            </CelulaCard>
            <CelulaCard id="cupons" grade="casafruti-todos-cards">
              <Card
                titulo={rotuloDoCard('cupons', 'Cupons')}
                valor={num(k.cupons)}
                ma={num(k.cupons_ma)}
                varMA={k.cupons_var_ma}
                aa={num(k.cupons_aa)}
                // BUG CORRIGIDO: aqui ia `k.cupons_aa` (o VALOR) no lugar da
                // variação, e o card exibia "+271.566%" em vez de -X%.
                varAA={k.cupons_var_aa}
                icon={Receipt}
                cor="#1d4ed8"
                onClick={() => setDetalhe('cupons')}
              />
            </CelulaCard>
            <CelulaCard id="ticket" grade="casafruti-todos-cards">
              <Card
                titulo={rotuloDoCard('ticket', 'Ticket médio')}
                valor={brl(k.ticket_medio)}
                ma={brl(k.ticket_ma)}
                varMA={
                  k.ticket_ma && k.ticket_medio
                    ? ((k.ticket_medio - k.ticket_ma) / k.ticket_ma) * 100
                    : null
                }
                aa={brl(k.ticket_aa)}
                varAA={
                  k.ticket_aa && k.ticket_medio
                    ? ((k.ticket_medio - k.ticket_aa) / k.ticket_aa) * 100
                    : null
                }
                icon={ShoppingCart}
                cor="#7c3aed"
                onClick={() => setDetalhe('ticket')}
              />
            </CelulaCard>
            {/* ===== cards operacionais: mesma grade, segunda linha ===== */}
            <CelulaCard id="perdas" grade="casafruti-todos-cards">
              <CardPerdasSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="consumo" grade="casafruti-todos-cards">
              <CardConsumoSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="inventario" grade="casafruti-todos-cards">
              <CardInventarioSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="estoques" grade="casafruti-todos-cards">
              <CardEstoqueSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="despesas" grade="casafruti-todos-cards">
              <CardDespesasSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="investimentos" grade="casafruti-todos-cards">
              <CardInvestimentosSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="fluxo" grade="casafruti-todos-cards">
              <CardFluxoSlot ano={ano} mes={mes} />
            </CelulaCard>
            <CelulaCard id="preco" grade="casafruti-todos-cards">
              <Card
                titulo={rotuloDoCard('preco', 'Preço médio')}
                valor={brl(k.preco_medio)}
                ma={brl(k.preco_ma)}
                varMA={
                  k.preco_ma && k.preco_medio
                    ? ((k.preco_medio - k.preco_ma) / k.preco_ma) * 100
                    : null
                }
                aa={brl(k.preco_aa)}
                varAA={
                  k.preco_aa && k.preco_medio
                    ? ((k.preco_medio - k.preco_aa) / k.preco_aa) * 100
                    : null
                }
                icon={Tag}
                cor="#0f766e"
                onClick={() => setDetalhe('preco')}
              />
            </CelulaCard>
          </CardsArrastaveis>
        )
      )}

      <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-gray-500">
        <span>
          {k?.lojas || 0} lojas no consolidado · CD fora dos totais
          {cd ? ` (${brlMil(cd.faturamento)} só para referência)` : ''}
        </span>
        <button
          type="button"
          onClick={() => void carregar(true)}
          className="inline-flex items-center gap-1 underline hover:text-gray-700"
        >
          <RefreshCw className="h-3 w-3" />
          {/*
            RÓTULO FIXO — 16/12/2026. Antes era `cacheHit ? 'Recalcular' :
            'Atualizar'`. Como o cache do desempenho expira, na maior parte do
            tempo o texto era "Atualizar" — o dono clicava em "Atualizar"
            procurando o "Recalcular", e concluía que o link não funcionava.
            Os dois caminhos chamam `carregar(true)`, isto é, os dois recalculam.
            Agora o rótulo diz o que o clique realmente faz.
          */}
          Recalcular
        </button>

        {/*
          ATUALIZAR CUSTO AGORA — 29/11/2026
          O custo do CMV (TGFCUS.CUSSEMICM) é carregado para a tabela
          `casafruti_custo`, uma linha por (produto, empresa, data). O cron roda
          às 05:10; este link permite atualizar sob demanda, sem esperar.

          Dispara empresa por empresa, mostrando o progresso, porque cada uma
          leva alguns segundos e o navegador não pode esperar tudo de uma vez.
        */}
        <button
          type="button"
          onClick={() => void atualizarCustoAgora()}
          disabled={custoRodando}
          className="inline-flex items-center gap-1 underline hover:text-gray-700 disabled:opacity-50 disabled:cursor-default"
          title="Carrega o custo médio (sem ICMS) dos produtos direto do ERP para a tabela local"
        >
          <Database className="h-3 w-3" />
          {custoRodando ? `Atualizando custo… ${custoPct}%` : 'Atualizar custo agora'}
        </button>
        {/* ITEM 4 — 17/12/2026: editor central de colunas e de cards */}
        <button
          type="button"
          onClick={() => setEditorAberto(true)}
          className="inline-flex items-center gap-1 underline hover:text-gray-700"
          title="Editar nome e posição das colunas da grade e dos cards desta tela"
        >
          <SlidersHorizontal className="h-3 w-3" />
          Editar colunas
        </button>
        {!custoRodando && custoMsg && <span className="text-[10px] text-gray-400">{custoMsg}</span>}

        {/*
        ITEM 4 — 17/12/2026: editor central. A aba COLUNAS mexe na grade de
        lojas (id `casafruti-lojas`); a aba CARDS mexe no arranjo dos cards
        (`casafruti-todos-cards`). Ambas usam as chaves que os componentes
        já leem, então o efeito é imediato e por usuário.
      */}
        <EditorColunasCards
          aberto={editorAberto}
          onFechar={() => setEditorAberto(false)}
          gradeId="casafruti-lojas"
          /* CHAVES REAIS da grade id="casafruti-lojas" — 17/12/2026.
             Antes eu passei chaves inventadas (`var`, `var_cf`, `cupons_ma`) e o
             `GridConfiguravel`, que filtra por chave existente ao gravar,
             DESCARTAVA metade da ordem — por isso "não salvava". */
          colunas={[
            { key: 'loja', titulo: 'Loja' },
            { key: 'faturamento', titulo: 'Faturamento' },
            { key: 'var_ma', titulo: '% Var' },
            { key: 'faturamento_ma', titulo: 'R$ M.A' },
            { key: 'faturamento_aa', titulo: 'R$ A.A' },
            { key: 'var_aa', titulo: '% Var A.A' },
            { key: 'cupons', titulo: 'Cupons' },
            { key: 'cupons_var_ma', titulo: '% Var CF' },
            { key: 'cupons_ma', titulo: 'Cup. M.A' },
            { key: 'ticket', titulo: 'Ticket' },
            { key: 'ticket_ma', titulo: 'Ticket M.A' },
            { key: 'cmv', titulo: 'CMV' },
            /**
             * `cmv_ma` FALTAVA AQUI — 18/12/2026 (TAREFA GRADE b).
             * A grade desenha 13 colunas e este editor listava 12: a coluna
             * "CMV M.A" existia na tela e não podia ser renomeada nem
             * reordenada por ninguém. É o mesmo defeito de chave inventada
             * que já apareceu aqui em 17/12, agora na direção oposta
             * (chave que existe na grade e falta no editor).
             * Regra que fica: o editor lista as chaves do próprio
             * `colunas={[...]}` da grade, nunca uma lista paralela.
             */
            { key: 'cmv_ma', titulo: 'CMV M.A' },
          ]}
          chaveCards="casafruti-todos-cards"
          cards={[
            { key: 'faturamento', titulo: 'Faturamento' },
            { key: 'cmv', titulo: 'CMV' },
            { key: 'cupons', titulo: 'Cupons' },
            { key: 'ticket', titulo: 'Ticket médio' },
            { key: 'preco', titulo: 'Preço médio' },
            { key: 'perdas', titulo: 'Perdas' },
            { key: 'consumo', titulo: 'Consumo' },
            { key: 'inventario', titulo: 'Inventário' },
            { key: 'estoques', titulo: 'Estoques' },
            { key: 'despesas', titulo: 'Despesas' },
            { key: 'investimentos', titulo: 'Investimentos' },
            { key: 'fluxo', titulo: 'Fluxo de Caixa' },
          ]}
        />
      </div>

      {/*
        BARRA DE PROGRESSO DA ATUALIZAÇÃO DE CUSTO — 29/11/2026
        Aparece só enquanto carrega. A % fica DENTRO da barra, como pedido;
        ao terminar, some e o resultado fica na linha de mensagem acima.
      */}
      {custoRodando && (
        <div className="mt-1.5">
          <div
            className="relative h-4 w-full rounded-full overflow-hidden"
            style={{ background: '#e5e7eb' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300 flex items-center justify-center"
              style={{
                width: Math.max(8, custoPct) + '%',
                background: '#1f6f78',
              }}
            >
              <span className="text-[9.5px] font-bold text-white tabular-nums">{custoPct}%</span>
            </div>
          </div>
        </div>
      )}

      {lojas.length > 0 && (
        <GridConfiguravel
          generico={null as unknown as LojaDes}
          id="casafruti-lojas"
          linhas={lojas}
          chaveLinha={(l) => String(l.codemp)}
          vazio="Nenhuma loja com movimento no período."
          rodapePorColuna={
            /*
              ITEM 11 — RODAPÉ POR COLUNA (29/11/2026)
              Antes era um `<tr>` fixo: se o dono ocultasse ou arrastasse uma
              coluna, o total escorregava e "% Var" caía sob "R$ M.A".
              Agora cada valor é preso à SUA coluna por `key`.
            */
            {
              loja: `TOTAL (${lojas.length} lojas)`,
              faturamento: brl(tot.fat),
              var_ma: <span style={{ color: varColor(totVarMA) }}>{varTxt(totVarMA)}</span>,
              faturamento_ma: brl(tot.fatMA),
              faturamento_aa: brl(tot.fatAA),
              var_aa: <span style={{ color: varColor(totVarAA) }}>{varTxt(totVarAA)}</span>,
              cupons: num(tot.cup),
              cupons_var_ma: <span style={{ color: varColor(totVarCF) }}>{varTxt(totVarCF)}</span>,
              cupons_ma: num(tot.cupMA),
              ticket: brl(totTicket),
              ticket_ma: brl(totTicketMA),
              cmv: pctTxt(totCmv),
              cmv_ma: pctTxt(k?.cmv_ma),
            }
          }
          colunas={[
            /**
             * LOJA EM DUAS COLUNAS — TAREFA CFAT e, 24/12/2026.
             * ================================================
             * O DONO: "verificar e corrigir a exibição da coluna LOJA na grade de
             * lojas para exibir em colunas separadas 'cód.loja' e 'descrição loja'
             * ao invés de concatenadas como está atualmente".
             *
             * Antes era UMA coluna imprimindo `{l.codemp} · {l.loja}` — o "10 ·
             * ARARUAMA" que aparece no print. Concatenado, não dá para ordenar por
             * código, nem alinhar, nem exportar separado.
             *
             * Agora: `codemp` (Cód.) fixa, larga o suficiente para 2 dígitos, e
             * `loja` (Loja) com o nome. As duas entram na config de colunas do
             * usuário, então cada um pode esconder/reordenar/redimensionar
             * independentemente (item a0/d).
             */
            {
              key: 'codemp',
              titulo: 'Cód.',
              largura: 62,
              min: 50,
              fixa: true,
              alinhamento: 'center',
              render: (l) => <span className="tabular-nums text-gray-500">{l.codemp}</span>,
              valorOrdenacao: (l) => Number(l.codemp) || 0,
            },
            {
              key: 'loja',
              titulo: 'Loja',
              largura: 230,
              min: 140,
              fixa: true,
              render: (l) => (
                <span className="text-gray-900 font-medium truncate block" title={l.loja}>
                  {l.loja}
                </span>
              ),
              valorOrdenacao: (l) => String(l.loja || ''),
            },
            {
              key: 'faturamento',
              titulo: 'Faturamento',
              largura: 128,
              min: 90,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-800">{brl(l.faturamento)}</span>
              ),
              valorOrdenacao: (l) => l.faturamento,
            },
            {
              key: 'var_ma',
              titulo: '% Var',
              largura: 78,
              min: 62,
              alinhamento: 'right',
              render: (l) => (
                <span
                  className="tabular-nums font-semibold"
                  style={{ color: varColor(l.cresc_ma) }}
                >
                  {varTxt(l.cresc_ma)}
                </span>
              ),
              valorOrdenacao: (l) => l.cresc_ma,
            },
            {
              // ITEM 6a — faturamento do MÊS ANTERIOR em valor absoluto.
              // A coluna % Var já existia; faltava o R$ que dá sentido a ela.
              key: 'faturamento_ma',
              titulo: 'R$ M.A',
              largura: 120,
              min: 85,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">
                  {l.faturamento_ma === null || l.faturamento_ma === undefined
                    ? '—'
                    : brl(l.faturamento_ma)}
                </span>
              ),
              valorOrdenacao: (l) => l.faturamento_ma,
            },
            {
              // ITEM 6e — faturamento do ano anterior.
              // O dono apontou que "não está exibindo": exibo o valor bruto e
              // trato o nulo com "—", porque sem base de comparação o backend
              // devolve null e a célula ficava vazia sem explicação.
              key: 'faturamento_aa',
              titulo: 'R$ A.A',
              largura: 120,
              min: 85,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">
                  {l.faturamento_aa === null || l.faturamento_aa === undefined
                    ? '—'
                    : brl(l.faturamento_aa)}
                </span>
              ),
              valorOrdenacao: (l) => l.faturamento_aa,
            },
            {
              key: 'var_aa',
              titulo: '% Var A.A',
              largura: 88,
              min: 70,
              alinhamento: 'right',
              render: (l) => (
                <span
                  className="tabular-nums font-semibold"
                  style={{ color: varColor(l.cresc_aa) }}
                >
                  {varTxt(l.cresc_aa)}
                </span>
              ),
              valorOrdenacao: (l) => l.cresc_aa,
            },
            {
              key: 'cupons',
              titulo: 'Cupons',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-600">{num(l.cupons)}</span>,
              valorOrdenacao: (l) => l.cupons,
            },
            {
              key: 'cupons_var_ma',
              titulo: '% Var CF',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => {
                const v = l.cupons_ma ? ((l.cupons - l.cupons_ma) / l.cupons_ma) * 100 : null
                return (
                  <span className="tabular-nums font-semibold" style={{ color: varColor(v) }}>
                    {varTxt(v)}
                  </span>
                )
              },
              valorOrdenacao: (l) =>
                l.cupons_ma ? ((l.cupons - l.cupons_ma) / l.cupons_ma) * 100 : null,
            },
            {
              key: 'cupons_ma',
              titulo: 'Cup. M.A',
              largura: 82,
              min: 65,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{num(l.cupons_ma)}</span>,
              valorOrdenacao: (l) => l.cupons_ma,
            },
            {
              key: 'ticket',
              titulo: 'Ticket',
              largura: 88,
              min: 70,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-600">{brl(l.ticket_medio)}</span>
              ),
              valorOrdenacao: (l) => l.ticket_medio,
            },
            {
              key: 'ticket_ma',
              titulo: 'Ticket M.A',
              largura: 92,
              min: 75,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{brl(l.ticket_ma)}</span>,
              valorOrdenacao: (l) => l.ticket_ma,
            },
            {
              key: 'cmv',
              titulo: 'CMV',
              largura: 74,
              min: 62,
              alinhamento: 'right',
              render: (l) => (
                <span className="tabular-nums text-gray-700">{pctTxt(l.cmv_parcial)}</span>
              ),
              valorOrdenacao: (l) => l.cmv_parcial,
            },
            {
              key: 'cmv_ma',
              titulo: 'CMV M.A',
              largura: 80,
              min: 68,
              alinhamento: 'right',
              render: (l) => <span className="tabular-nums text-gray-500">{pctTxt(l.cmv_ma)}</span>,
              valorOrdenacao: (l) => l.cmv_ma,
            },
          ]}
        />
      )}

      <div className="text-[10px] text-gray-400">
        Fonte: TGFCAB.VLRNOTA · TGFITE.QTDNEG · TOPs 1101/1154/1156 · sem tabelas AD_*. Grade e
        cards somente lojas; o CD fica fora dos totais.
      </div>

      {detalhe && (
        /**
         * LAYOUT POR CARD — CORRIGIDO 02/12/2026 (item 5)
         * ==============================================
         * O DONO: "todos os cards de KPI (cupons, ticket médio, preço médio)
         * herdaram o layout do card faturamento indevidamente. Não foi
         * solicitado isto! Restaurar colunas e filtros como antes e manter
         * somente o layout."
         *
         * CAUSA: eu apliquei o `DetalheGruposNovo` a TODOS os `detalhe`, e
         * não só ao faturamento e ao CMV. Os três KPIs passaram a mostrar as
         * colunas de R$ Mês / R$ A.A / R$ M.A, que não fazem sentido para
         * cupons (número), ticket (R$) e preço (R$).
         *
         * CORREÇÃO: só `faturamento` e `cmv` usam o layout novo — foram os
         * dois que o dono pediu. Os demais voltam ao `DetalheGrupo` de antes,
         * com as colunas e filtros originais. O layout novo é MANTIDO onde
         * foi pedido.
         */
        /**
         * TODOS OS CARDS USAM O MESMO COMPONENTE — 03/12/2026
         * =================================================
         * O DONO: "verificar e corrigir se algum card, kpi ou tela utiliza
         * DetalheGrupo antigo".
         *
         * O `DetalheGrupo` antigo ainda servia cupons, ticket e preço. Ele
         * tinha o mesmo defeito de origem que eu já corrijo no novo (somar
         * cupons das linhas) e layouts divergentes. Agora os CINCO cards usam
         * `DetalheGruposNovo`, e as colunas se adaptam ao tipo:
         *
         *   faturamento → R$ Mês / R$ A.A / R$ M.A
         *   cmv ......... → % CMV Mês / A.A / M.A + variação em p.p.
         *   cupons ...... → Cupons / A.A / M.A (contagem)
         *   ticket ...... → Ticket / A.A / M.A (R$)
         *   preço ....... → Preço / A.A / M.A (R$)
         *
         * Um componente, uma regra de total, um layout. O antigo fica no
         * arquivo sem uso — reverter é trocar esta linha.
         */
        <DetalheGruposNovo
          tipo={detalhe}
          tituloCard={META_DETALHE[detalhe]?.titulo || 'Total do nível'}
          periodo={`${String(mes).padStart(2, '0')}/${ano}`}
          comparativos={dados?.comparativos}
          onFechar={() => setDetalhe(null)}
          ano={ano}
          mes={mes}
          kpis={dados?.kpis}
        />
      )}
    </div>
  )
}

const META_DETALHE: Record<
  TipoDetalhe,
  {
    titulo: string
    cMes: string
    cAA: string
    cMA: string
    fmt: 'moeda' | 'num' | 'pct'
    cor: string
  }
> = {
  faturamento: {
    titulo: 'Faturamento por grupo de produtos',
    cMes: 'R$ Mês',
    cAA: 'R$ A.A',
    cMA: 'R$ M.A',
    fmt: 'moeda',
    cor: '#14532d',
  },
  cmv: {
    titulo: 'CMV por grupo de produtos',
    cMes: 'CMV Mês',
    cAA: 'CMV A.A',
    cMA: 'CMV M.A',
    fmt: 'pct',
    cor: '#b45309',
  },
  cupons: {
    titulo: 'Cupons por grupo de produtos',
    cMes: 'Cupons Mês',
    cAA: 'Cupons A.A',
    cMA: 'Cupons M.A',
    fmt: 'num',
    cor: '#1d4ed8',
  },
  ticket: {
    titulo: 'Ticket médio por grupo de produtos',
    cMes: 'Ticket Mês',
    cAA: 'Ticket A.A',
    cMA: 'Ticket M.A',
    fmt: 'moeda',
    cor: '#7c3aed',
  },
  preco: {
    titulo: 'Preço médio por grupo de produtos',
    cMes: 'R$ Médio Mês',
    cAA: 'R$ Médio A.A',
    cMA: 'R$ Médio M.A',
    fmt: 'moeda',
    cor: '#0f766e',
  },
}

/**
 * DETALHE EM 3 NÍVEIS
 *
 * NÍVEIS
 *   1. grupos PAI → 2. subgrupos (duplo clique) → 3. produtos (tela própria)
 *
 * REGRAS DE CONSOLIDAÇÃO DO RODAPÉ (por que não é média simples)
 *  · faturamento e cupons: SOMA
 *  · CMV %: custo total ÷ faturamento total — média de percentuais daria
 *    número errado quando os grupos têm pesos diferentes
 *  · ticket e preço: soma dos valores ÷ soma dos cupons/qtd
 */
function DetalheGrupo({
  tipo,
  periodo,
  comparativos,
  onFechar,
  ano,
  mes,
  kpis,
}: {
  tipo: TipoDetalhe
  periodo: string
  comparativos?: { aa?: string; ma?: string }
  onFechar: () => void
  ano: number
  mes: number
  /** KPIs do card — fonte do total para métricas de contagem (cupons/ticket/preço) */
  kpis?: any
}) {
  const [telaCheia, setTelaCheia] = useState(false)
  /** tela cheia da tela de PRODUTOS (item 1.1b) — independente da do detalhe */
  const [prodTelaCheia, setProdTelaCheia] = useState(false)
  const meta = META_DETALHE[tipo]

  const [nivel1, setNivel1] = useState<GrupoDes[] | null>(null)
  const [carregandoN1, setCarregandoN1] = useState(true)
  const [erroN1, setErroN1] = useState('')
  const [deCache, setDeCache] = useState(false)

  const [paiAberto, setPaiAberto] = useState<GrupoDes | null>(null)
  const [subgrupos, setSubgrupos] = useState<GrupoDes[] | null>(null)
  const [carregandoSub, setCarregandoSub] = useState(false)
  const [erroSub, setErroSub] = useState('')
  /** { codigo_do_pai: [subgrupos] } — vem junto com os pais numa só chamada */
  const [mapaFilhos, setMapaFilhos] = useState<Record<string, GrupoDes[]>>({})

  const [grupoAberto, setGrupoAberto] = useState<GrupoDes | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)
  const [carregandoProd, setCarregandoProd] = useState(false)
  const [erroProd, setErroProd] = useState('')

  const [segundos, setSegundos] = useState(0)
  const ocupado = carregandoN1 || carregandoSub || carregandoProd

  useEffect(() => {
    if (!ocupado) {
      setSegundos(0)
      return
    }
    const inicio = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - inicio) / 1000)), 250)
    return () => clearInterval(t)
  }, [ocupado])

  useEffect(() => {
    let vivo = true
    setCarregandoN1(true)
    setErroN1('')
    ;(async () => {
      try {
        // COMPATÍVEL COM OS DOIS FORMATOS — CORRIGIDO 28/11/2026
        //
        // O backend NOVO devolve pai e filhos numa só chamada (campo `filhos`).
        // O ANTIGO, que é o que está no ar enquanto o deploy de hooks está
        // bloqueado, exige `nivel=pai`.
        //
        // BUG: eu chamava o formato novo e, se ele LANÇASSE, caía no `catch`
        // externo — nunca no fallback. Resultado: a tela mostrava
        // "Something went wrong" sem tentar o formato que funciona.
        // Agora cada tentativa tem seu próprio try: uma falha leva à próxima,
        // não ao erro.
        // ORDEM INVERTIDA EM 28/11/2026 (incidente "File not found.")
        //
        // O backend NO AR é o formato ANTIGO: exige `nivel=pai` e devolve
        // `{ grupos }`. A primeira tentativa sem `nivel` dá 404 porque a rota
        // restaurada valida o parâmetro.
        //
        // Eu chamava o formato novo primeiro e, quando ele dava 404, o 404
        // pintava na tela como "File not found." antes do fallback. Agora a
        // ordem é: formato ANTIGO primeiro (é o que existe), e o NOVO só é
        // tentado se o antigo vier vazio.
        let r: any = null
        try {
          r = await buscarComCache(
            `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=pai&tipo=${tipo}`,
          )
        } catch (e2: any) {
          r = null
          if (vivo) setErroN1(e2?.message || String(e2))
        }
        if (!r || !r.grupos || !r.grupos.length) {
          try {
            const r2 = await buscarComCache(
              `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&tipo=${tipo}`,
            )
            if (r2 && r2.grupos) {
              r = r2
              if (vivo) setErroN1('')
            }
          } catch (_) {
            /* mantém o erro do formato antigo */
          }
        }
        if (vivo && r) {
          setNivel1(r?.grupos || [])
          setMapaFilhos((r?.filhos || {}) as Record<string, GrupoDes[]>)
          setDeCache(!!r?.cache?.hit)
        }
      } finally {
        if (vivo) setCarregandoN1(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes, tipo])

  const voltarParaPais = () => {
    setPaiAberto(null)
    setSubgrupos(null)
    setGrupoAberto(null)
    setProdutos(null)
  }

  const voltarParaSubgrupos = () => {
    setGrupoAberto(null)
    setProdutos(null)
  }

  const abrirSubgrupos = async (g: GrupoDes) => {
    if (paiAberto && paiAberto.codgrupo === g.codgrupo) {
      voltarParaPais()
      return
    }
    setPaiAberto(g)
    setErroSub('')
    setGrupoAberto(null)
    setProdutos(null)
    // INSTANTÂNEO quando os subgrupos já vieram na carga inicial
    const prontos = mapaFilhos[String(g.codgrupo)]
    if (prontos) {
      setSubgrupos(prontos)
      setCarregandoSub(false)
      return
    }
    setSubgrupos(null)
    setCarregandoSub(true)
    try {
      let r: any = null
      // Formato ANTIGO primeiro (é o que está no ar): uma chamada por pai.
      // O cache do front faz o segundo clique neste mesmo pai ser instantâneo.
      r = await buscarComCache(
        `/backend/v1/casafruti/grupos-arvore?ano=${ano}&mes=${mes}&nivel=filho&pai=${g.codgrupo}&tipo=${tipo}`,
      )
      const lista = (r?.grupos || []) as GrupoDes[]
      setSubgrupos(lista)
      setMapaFilhos((prev) => Object.assign({}, prev, { [String(g.codgrupo)]: lista }))
    } catch (e: any) {
      setErroSub(e?.message || String(e))
    } finally {
      setCarregandoSub(false)
    }
  }

  const abrirProdutos = async (g: GrupoDes) => {
    setGrupoAberto(g)
    setProdutos(null)
    setErroProd('')
    setCarregandoProd(true)
    try {
      const r = await buscarComCache(
        `/backend/v1/casafruti/grupo-produtos?ano=${ano}&mes=${mes}&grupo=${g.codgrupo}&tipo=${tipo}`,
      )
      setProdutos(r?.produtos || [])
    } catch (e: any) {
      setErroProd(e?.message || String(e))
    } finally {
      setCarregandoProd(false)
    }
  }

  const listaAtiva: GrupoDes[] = paiAberto ? subgrupos || [] : nivel1 || []

  const fmt = (v: number | null | undefined) => {
    if (v === null || v === undefined) return '—'
    if (meta.fmt === 'moeda') return brl(v)
    if (meta.fmt === 'pct') return pctTxt(v)
    return num(v)
  }

  const varColor = (v: number | null | undefined) =>
    v === null || v === undefined ? '#9ca3af' : v >= 0 ? '#047857' : '#b91c1c'

  const varTxtCor = (v: number | null | undefined) => (
    <span className="tabular-nums font-semibold" style={{ color: varColor(v) }}>
      {varTxt(v)}
    </span>
  )

  const valorDe = (g: GrupoDes) => {
    if (tipo === 'faturamento')
      return {
        mes: g.faturamento_mes,
        aa: g.faturamento_aa,
        ma: g.faturamento_ma,
        vAA: g.var_aa,
        vMA: g.var_ma,
      }
    if (tipo === 'cmv')
      return { mes: g.cmv_mes, aa: g.cmv_aa, ma: g.cmv_ma, vAA: g.cmv_var_aa, vMA: g.cmv_var_ma }
    if (tipo === 'cupons')
      return {
        mes: g.cupons_mes,
        aa: g.cupons_aa,
        ma: g.cupons_ma,
        vAA: g.cupons_var_aa,
        vMA: g.cupons_var_ma,
      }
    if (tipo === 'ticket')
      return {
        mes: g.ticket_mes,
        aa: g.ticket_aa,
        ma: g.ticket_ma,
        vAA: g.ticket_var_aa,
        vMA: g.ticket_var_ma,
      }
    return {
      mes: g.preco_mes,
      aa: g.preco_aa,
      ma: g.preco_ma,
      vAA: g.preco_var_aa,
      vMA: g.preco_var_ma,
    }
  }

  const totalFat = listaAtiva.reduce((a, g) => a + (g.faturamento_mes || 0), 0)
  const totalFatAA = listaAtiva.reduce((a, g) => a + (g.faturamento_aa || 0), 0)
  const totalFatMA = listaAtiva.reduce((a, g) => a + (g.faturamento_ma || 0), 0)
  const totalCup = listaAtiva.reduce((a, g) => a + (g.cupons_mes || 0), 0)
  const totalCupAA = listaAtiva.reduce((a, g) => a + (g.cupons_aa || 0), 0)
  const totalCupMA = listaAtiva.reduce((a, g) => a + (g.cupons_ma || 0), 0)
  const totalQtd = listaAtiva.reduce((a, g) => a + (g.qtd_mes || 0), 0)
  const totalQtdAA = listaAtiva.reduce((a, g) => a + (g.qtd_aa || 0), 0)
  const totalQtdMA = listaAtiva.reduce((a, g) => a + (g.qtd_ma || 0), 0)

  const cmvPonderado = (campo: 'mes' | 'aa' | 'ma') => {
    const fatKey =
      campo === 'mes' ? 'faturamento_mes' : campo === 'aa' ? 'faturamento_aa' : 'faturamento_ma'
    const cmvKey = campo === 'mes' ? 'cmv_mes' : campo === 'aa' ? 'cmv_aa' : 'cmv_ma'
    const fat = listaAtiva.reduce((a, g: any) => a + (g[fatKey] || 0), 0)
    if (!fat) return null
    const custo = listaAtiva.reduce(
      (a, g: any) => a + ((g[cmvKey] || 0) / 100) * (g[fatKey] || 0),
      0,
    )
    return (custo / fat) * 100
  }

  /**
   * RODAPÉ IGUAL AO CARD — itens b e c (02/12/2026)
   * ==============================================
   * O DONO: "o card CUPONS está com valores no card diferentes dos exibidos
   * no rodapé do nível 1" — e o mesmo para TICKET MÉDIO.
   *
   * MEDIDO em nov/26:
   *   card cupons ....... 290.221
   *   rodapé somando .... 848.296     ← 2,9×
   *
   * CAUSA (não é arredondamento): uma MESMA nota fiscal tem itens de vários
   * grupos. Somar `cupons` das linhas conta essa nota uma vez por grupo a que
   * ela pertence. O card acerta porque faz `COUNT(DISTINCT NUNOTA)` no total.
   * Pela mesma razão o ticket por grupo sai 21,14 (não 61,58).
   *
   * A regra já está aplicada no `DetalheGruposNovo` (faturamento/CMV) e vale
   * aqui também: métrica de CONTAGEM só existe no todo. Cupom, ticket e preço
   * vêm do card; faturamento e CMV continuam somando.
   */
  const doCard = (campo: string) => {
    const v = (kpis as any)?.[campo]
    return typeof v === 'number' ? v : null
  }

  const totMes: number | null = (() => {
    if (tipo === 'faturamento') return totalFat
    if (tipo === 'cupons') return doCard('cupons') ?? totalCup
    if (tipo === 'cmv') return cmvPonderado('mes')
    if (tipo === 'ticket') return doCard('ticket_medio') ?? (totalCup ? totalFat / totalCup : null)
    return doCard('preco_medio') ?? (totalQtd ? totalFat / totalQtd : null)
  })()
  const totAA: number | null = (() => {
    if (tipo === 'faturamento') return totalFatAA
    if (tipo === 'cupons') return doCard('cupons_aa') ?? totalCupAA
    if (tipo === 'cmv') return cmvPonderado('aa')
    if (tipo === 'ticket')
      return doCard('ticket_aa') ?? (totalCupAA ? totalFatAA / totalCupAA : null)
    return doCard('preco_aa') ?? (totalQtdAA ? totalFatAA / totalQtdAA : null)
  })()
  const totMA: number | null = (() => {
    if (tipo === 'faturamento') return totalFatMA
    if (tipo === 'cupons') return doCard('cupons_ma') ?? totalCupMA
    if (tipo === 'cmv') return cmvPonderado('ma')
    if (tipo === 'ticket')
      return doCard('ticket_ma') ?? (totalCupMA ? totalFatMA / totalCupMA : null)
    return doCard('preco_ma') ?? (totalQtdMA ? totalFatMA / totalQtdMA : null)
  })()

  const varDe = (atual: number | null, anterior: number | null) => {
    if (atual === null || atual === undefined || !anterior) return null
    return Math.round(((atual - anterior) / anterior) * 1000) / 10
  }

  const pct2 = (v: number | null | undefined) =>
    v === null || v === undefined
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

  const colunasGrupo: ColunaGrid<GrupoDes>[] = [
    {
      key: 'grupo',
      titulo: paiAberto ? 'Subgrupo' : 'Grupo pai de produtos',
      largura: 260,
      min: 140,
      fixa: true,
      render: (g) => (
        <div className="min-w-0">
          <div className="text-gray-900 truncate" title={g.grupo}>
            {g.grupo}
          </div>
          <div className="text-[9px] text-gray-400 leading-tight">
            {paiAberto ? 'duplo clique: produtos' : 'duplo clique: subgrupos'}
          </div>
        </div>
      ),
      valorOrdenacao: (g) => g.grupo,
    },
    {
      key: 'partic',
      titulo: '% Part.',
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums text-gray-600">
          {pct2(totalFat ? ((g.faturamento_mes || 0) / totalFat) * 100 : null)}
        </span>
      ),
      valorOrdenacao: (g) => (totalFat ? (g.faturamento_mes || 0) / totalFat : 0),
    },
    {
      key: 'mes',
      titulo: meta.cMes,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => (
        <span className="tabular-nums font-semibold text-gray-900">{fmt(valorDe(g).mes)}</span>
      ),
      valorOrdenacao: (g) => valorDe(g).mes,
    },
    {
      key: 'aa',
      titulo: meta.cAA,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => <span className="tabular-nums text-gray-600">{fmt(valorDe(g).aa)}</span>,
      valorOrdenacao: (g) => valorDe(g).aa,
    },
    {
      key: 'var_aa',
      titulo: '% var a.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (g) => varTxtCor(valorDe(g).vAA),
      valorOrdenacao: (g) => valorDe(g).vAA,
    },
    {
      key: 'ma',
      titulo: meta.cMA,
      largura: 130,
      min: 80,
      alinhamento: 'right',
      render: (g) => <span className="tabular-nums text-gray-600">{fmt(valorDe(g).ma)}</span>,
      valorOrdenacao: (g) => valorDe(g).ma,
    },
    {
      key: 'var_ma',
      titulo: '% var m.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (g) => varTxtCor(valorDe(g).vMA),
      valorOrdenacao: (g) => valorDe(g).vMA,
    },
  ]

  // ---------------------------------------------------------------
  // DERIVAÇÃO TOLERANTE A PAYLOAD ANTIGO
  // O hook que acrescenta `custo_medio_mes`/`venda_media_mes` está pronto mas
  // não chega à instância (deploy de hooks bloqueado). Derivamos dos campos
  // que já existem:
  //   preco_mes = faturamento ÷ qtd  → é a venda média
  //   cmv_mes   = custo ÷ faturamento → custo médio = preco_mes × cmv/100
  // Quando o backend novo subir, os campos explícitos têm precedência.
  // ---------------------------------------------------------------
  const vendaMediaDe = (p: any): number | null => {
    if (p.venda_media_mes !== undefined && p.venda_media_mes !== null) return p.venda_media_mes
    if (p.preco_mes !== undefined && p.preco_mes !== null) return p.preco_mes
    return null
  }
  const custoMedioDe = (p: any): number | null => {
    if (p.custo_medio_mes !== undefined && p.custo_medio_mes !== null) return p.custo_medio_mes
    const vm = vendaMediaDe(p)
    const cmv = p.cmv_mes
    if (vm === null || cmv === null || cmv === undefined) return null
    return vm * (cmv / 100)
  }

  /** ITEM 1.1c — R$ CMV = custo médio × quantidade vendida */
  const cmvReaisDe = (p: any, base: 'mes' | 'aa' | 'ma' = 'mes'): number | null => {
    const cm = base === 'mes' ? custoMedioDe(p) : null
    const q = base === 'mes' ? p.qtd_mes : base === 'aa' ? p.qtd_aa : p.qtd_ma
    if (cm !== null && q) return cm * q
    const pctCmv = base === 'mes' ? p.cmv_mes : base === 'aa' ? p.cmv_aa : p.cmv_ma
    const fat =
      base === 'mes' ? p.faturamento_mes : base === 'aa' ? p.faturamento_aa : p.faturamento_ma
    if (pctCmv !== null && pctCmv !== undefined && fat) return (pctCmv / 100) * fat
    return null
  }

  // ==================================================================
  // TOTAIS DO NÍVEL DE PRODUTOS (itens 1.1e e 1.1f)
  //
  // Cada métrica tem regra própria — e elas DIFEREM:
  //  · faturamento, cupons, R$ CMV: SOMA (grandeza aditiva)
  //  · CMV %: R$ CMV total ÷ R$ total (nunca média de percentuais)
  //  · ticket: faturamento ÷ cupons · preço médio: faturamento ÷ quantidade
  // ==================================================================
  const somarProd = (
    campo:
      | 'faturamento'
      | 'fatAA'
      | 'fatMA'
      | 'cupons'
      | 'cupAA'
      | 'cupMA'
      | 'qtd'
      | 'qtdAA'
      | 'qtdMA',
  ) => {
    const lista = produtos || []
    return lista.reduce((a: number, p: any) => {
      switch (campo) {
        case 'faturamento':
          return a + (p.faturamento_mes || 0)
        case 'fatAA':
          return a + (p.faturamento_aa || 0)
        case 'fatMA':
          return a + (p.faturamento_ma || 0)
        case 'cupons':
          return a + (p.cupons_mes || 0)
        case 'cupAA':
          return a + (p.cupons_aa || 0)
        case 'cupMA':
          return a + (p.cupons_ma || 0)
        case 'qtd':
          return a + (p.qtd_mes || 0)
        case 'qtdAA':
          return a + (p.qtd_aa || 0)
        case 'qtdMA':
          return a + (p.qtd_ma || 0)
        default:
          return a
      }
    }, 0)
  }

  const totProdFat = somarProd('faturamento')
  const totProdFatAA = somarProd('fatAA')
  const totProdFatMA = somarProd('fatMA')
  const totProdCup = somarProd('cupons')
  const totProdCupAA = somarProd('cupAA')
  const totProdCupMA = somarProd('cupMA')
  const totProdQtd = somarProd('qtd')
  const totProdQtdAA = somarProd('qtdAA')
  const totProdQtdMA = somarProd('qtdMA')
  const totProdCmvReais = (produtos || []).reduce(
    (a: number, p: any) => a + (cmvReaisDe(p, 'mes') || 0),
    0,
  )
  const totProdCmvPct = totProdFat ? (totProdCmvReais / totProdFat) * 100 : null
  const totProdCustoTotal = (produtos || []).reduce(
    (a: number, p: any) => a + (custoMedioDe(p) || 0) * (p.qtd_mes || 0),
    0,
  )

  const metricaProd = (qual: 'mes' | 'aa' | 'ma'): number | null => {
    if (tipo === 'faturamento')
      return qual === 'mes' ? totProdFat : qual === 'aa' ? totProdFatAA : totProdFatMA
    if (tipo === 'cmv') return totProdCmvPct
    if (tipo === 'cupons')
      return qual === 'mes' ? totProdCup : qual === 'aa' ? totProdCupAA : totProdCupMA
    if (tipo === 'ticket') {
      const fat = qual === 'mes' ? totProdFat : qual === 'aa' ? totProdFatAA : totProdFatMA
      const cup = qual === 'mes' ? totProdCup : qual === 'aa' ? totProdCupAA : totProdCupMA
      return cup ? fat / cup : null
    }
    const fat = qual === 'mes' ? totProdFat : qual === 'aa' ? totProdFatAA : totProdFatMA
    const qtd = qual === 'mes' ? totProdQtd : qual === 'aa' ? totProdQtdAA : totProdQtdMA
    return qtd ? fat / qtd : null
  }
  const totProdMes = metricaProd('mes')
  const totProdAA = metricaProd('aa')
  const totProdMA = metricaProd('ma')

  /**
   * RODAPÉ DA GRADE DE PRODUTOS — item 1.1b (29/11/2026)
   * ====================================================
   * O dono pediu, no rodapé:
   *   · "Custo médio"  = custo médio PONDERADO dos itens na tela
   *   · "Venda média"  = venda média PONDERADA dos itens na tela
   *   · "% CMV"        = R$ CMV ÷ R$ Mês
   *   · "R$ Mês"       = somatório de R$ Mês de cada item
   *   · "% Part."      = soma do % Part. de cada item (= 100%)
   *
   * Passou a ser `rodapePorColuna`: com as colunas `Qtd` e `R$ Mês` novas, o
   * `<tr>` fixo escorregaria — e o dono acabou de cobrar exatamente esse
   * defeito no item 11.
   *
   * PONDERADO, não média simples: soma(custo)/soma(qtd). Dividir o total pelo
   * número de itens daria número sem significado.
   */
  const rodapeProdutos: Record<string, any> = {
    produto: `TOTAL (${(produtos || []).length} produtos)`,
    qtd: totProdQtd ? totProdQtd.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—',
    custo_medio: totProdQtd ? brl(totProdCustoTotal / totProdQtd) : '—',
    venda_media: totProdQtd ? brl(totProdFat / totProdQtd) : '—',
    pct_cmv: pct2(totProdCmvPct),
    partic: '100,00%',
    cmv_reais: totProdCmvReais ? brl(totProdCmvReais) : '—',
    fat_mes_col: brl(totProdFat),
    mes: fmt(totProdMes),
    aa: fmt(totProdAA),
    var_aa: varTxtCor(varDe(totProdMes, totProdAA)),
    ma: fmt(totProdMA),
    var_ma: varTxtCor(varDe(totProdMes, totProdMA)),
  }

  const campoProd = (p: any, base: 'mes' | 'aa' | 'ma') => {
    if (tipo === 'faturamento')
      return base === 'mes'
        ? p.faturamento_mes
        : base === 'aa'
          ? p.faturamento_aa
          : p.faturamento_ma
    if (tipo === 'cmv') return base === 'mes' ? p.cmv_mes : base === 'aa' ? p.cmv_aa : p.cmv_ma
    if (tipo === 'cupons')
      return base === 'mes' ? p.cupons_mes : base === 'aa' ? p.cupons_aa : p.cupons_ma
    if (tipo === 'ticket')
      return base === 'mes' ? p.ticket_mes : base === 'aa' ? p.ticket_aa : p.ticket_ma
    return base === 'mes' ? p.preco_mes : base === 'aa' ? p.preco_aa : p.preco_ma
  }
  const campoProdVar = (p: any, base: 'aa' | 'ma') => {
    if (tipo === 'faturamento') return base === 'aa' ? p.var_aa : p.var_ma
    if (tipo === 'cmv') return base === 'aa' ? p.cmv_var_aa : p.cmv_var_ma
    if (tipo === 'cupons') return base === 'aa' ? p.cupons_var_aa : p.cupons_var_ma
    if (tipo === 'ticket') return base === 'aa' ? p.ticket_var_aa : p.ticket_var_ma
    return base === 'aa' ? p.preco_var_aa : p.preco_var_ma
  }

  /**
   * CÓDIGO EM COLUNA PRÓPRIA — 01/12/2026
   * =====================================
   * O dono, item 1 da TAREFA CASAFRUTI: "toda tela que possuir o nível
   * 'produtos do subgrupo' deve separar em coluna exclusiva o código do
   * produto da descrição do produto, ao invés de exibi-los concatenados".
   *
   * AQUI estavam concatenados: `{p.codprod} · {p.produto}` numa célula só.
   * Era o caso mais grave, porque `codprod` nem podia ser ordenado nem
   * buscado separadamente.
   */
  const colunasProduto: ColunaGrid<any>[] = [
    {
      key: 'codprod',
      titulo: 'Código',
      largura: 85,
      min: 65,
      fixa: true,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600 font-medium">{p.codprod}</span>,
      valorOrdenacao: (p) => p.codprod,
    },
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 260,
      min: 140,
      render: (p) => (
        <span className="text-gray-900 truncate block" title={p.produto}>
          {p.produto}
        </span>
      ),
      valorOrdenacao: (p) => p.produto,
    },
    /**
     * QTD — itens 1.1a / 2.1a / 3.1a / 4.1a / 5.1a (29/11/2026)
     *
     * O dono pediu a mesma coluna nos 5 cards, "à esquerda da coluna Custo
     * médio": a quantidade vendida do item no mês. Sem ela o custo médio
     * aparecia solto, sem base de comparação.
     *
     * O backend já entregava `qtd_mes` desde a migração para
     * `casafruti_produto_metricas` — faltava exibir.
     */
    {
      key: 'qtd',
      titulo: 'Qtd',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-gray-600">
          {p.qtd_mes === null || p.qtd_mes === undefined
            ? '—'
            : p.qtd_mes.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}
        </span>
      ),
      valorOrdenacao: (p) => p.qtd_mes || 0,
    },
    {
      key: 'custo_medio',
      titulo: 'Custo médio',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{brl(custoMedioDe(p))}</span>,
      valorOrdenacao: (p) => custoMedioDe(p),
    },
    {
      key: 'venda_media',
      titulo: 'Venda média',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{brl(vendaMediaDe(p))}</span>,
      valorOrdenacao: (p) => vendaMediaDe(p),
    },
    {
      key: 'pct_cmv',
      titulo: '% CMV',
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (p) => {
        // ITEM 1.1d — "% CMV deve ser = R$ CMV / R$ Mês".
        // Calculo exatamente por essa razão em vez de usar o percentual que
        // vem do backend, para que a coluna feche com as duas vizinhas.
        const cmvR = cmvReaisDe(p, 'mes')
        const fatM = p.faturamento_mes
        const pct = cmvR !== null && fatM ? (cmvR / fatM) * 100 : p.cmv_mes
        return (
          <span
            className="tabular-nums font-semibold"
            style={{ color: (pct || 0) > 60 ? '#b91c1c' : '#334155' }}
          >
            {pct2(pct)}
          </span>
        )
      },
      valorOrdenacao: (p) => p.cmv_mes,
    },
    {
      key: 'partic',
      titulo: '% Part.',
      largura: 80,
      min: 65,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-gray-500">
          {pct2(totProdFat ? ((p.faturamento_mes || 0) / totProdFat) * 100 : null)}
        </span>
      ),
      valorOrdenacao: (p) => p.faturamento_mes,
    },
    {
      // ITEM 1.1c — R$ CMV, à esquerda de "R$ Mês"
      key: 'cmv_reais',
      titulo: 'R$ CMV',
      largura: 118,
      min: 85,
      alinhamento: 'right',
      render: (p) => {
        const v = cmvReaisDe(p, 'mes')
        return (
          <span className="tabular-nums text-gray-700">
            {v === null || v === undefined ? '—' : brl(v)}
          </span>
        )
      },
      valorOrdenacao: (p) => cmvReaisDe(p, 'mes'),
    },
    /**
     * R$ MÊS — itens 2.1a / 3.1a / 4.1a / 5.1a (29/11/2026)
     *
     * "inserir coluna R$ Mês à direita de R$ CMV para exibir os valores
     *  vendidos por item".
     *
     * Sem ela, o R$ CMV aparecia sem o faturamento ao lado e o % CMV não
     * tinha como ser conferido na linha.
     */
    // só nos 4 cards que NÃO são faturamento: ali a coluna `mes` já mostra o
    // faturamento e esta repetiria o valor
    ...(tipo === 'faturamento'
      ? []
      : [
          {
            key: 'fat_mes_col',
            titulo: 'R$ Mês',
            largura: 122,
            min: 85,
            alinhamento: 'right' as const,
            render: (p: any) => (
              <span className="tabular-nums font-semibold text-gray-900">
                {brl(p.faturamento_mes)}
              </span>
            ),
            valorOrdenacao: (p: any) => p.faturamento_mes || 0,
          },
        ]),
    {
      /**
       * Na visão de FATURAMENTO esta coluna já é o "R$ Mês" — e a coluna
       * `fat_mes_col` criada acima repetiria o mesmo número.
       *
       * Solução: ela some quando o tipo é faturamento (a `fat_mes_col` cobre),
       * e permanece nos outros 4 cards, onde `campoProd` devolve a métrica
       * própria (CMV %, cupons, ticket, preço) e NÃO o faturamento.
       */
      key: 'mes',
      titulo: meta.cMes,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums font-semibold text-gray-900">{fmt(campoProd(p, 'mes'))}</span>
      ),
      valorOrdenacao: (p) => campoProd(p, 'mes'),
    },
    {
      key: 'aa',
      titulo: meta.cAA,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{fmt(campoProd(p, 'aa'))}</span>,
      valorOrdenacao: (p) => campoProd(p, 'aa'),
    },
    {
      key: 'var_aa',
      titulo: '% var a.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => varTxtCor(campoProdVar(p, 'aa')),
      valorOrdenacao: (p) => campoProdVar(p, 'aa'),
    },
    {
      key: 'ma',
      titulo: meta.cMA,
      largura: 125,
      min: 80,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-600">{fmt(campoProd(p, 'ma'))}</span>,
      valorOrdenacao: (p) => campoProd(p, 'ma'),
    },
    {
      key: 'var_ma',
      titulo: '% var m.a',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => varTxtCor(campoProdVar(p, 'ma')),
      valorOrdenacao: (p) => campoProdVar(p, 'ma'),
    },
  ]

  /**
   * BARRA DE PROGRESSO — UNIFICADA NO PADRÃO DO SISTEMA (25/12/2026)
   * ===============================================================
   * TAREFA CFAT b do dono: "Verificar e corrigir se todas as barras de
   * progressão estão com evolução real do % de carregamento".
   *
   * ESTA BARRA ERA UMA CÓPIA LOCAL, fora do padrão:
   *   · `pct = segundos / alvo * 100`, com alvo fixo (70/25/95 s) — pura
   *     estimativa por tempo;
   *   · o número ficava FORA da barra (no canto direito do rótulo), o oposto
   *     do que o dono pediu em 16/12 ("% DENTRO da barra");
   *   · o teto era 95%, então em consulta lenta o número congelava — o mesmo
   *     defeito que já havia sido corrigido na barra comum.
   *
   * Agora usa o `BarraProgresso` do projeto (`@/components/casafruti/...`),
   * que traz o % dentro da barra e declara no rodapé se o número é medido ou
   * estimado. A estimativa por tempo continua — é o que a rota permite, já que
   * é uma chamada só — mas agora ela não passa de 99% nem finge ser real.
   */
  const BarraProgressoEtapa = ({ rotulo, etapa }: { rotulo: string; etapa: string }) => {
    const alvo = etapa === 'produtos' ? 95000 : etapa === 'subgrupos' ? 25000 : 70000
    return (
      <div className="px-3 py-3">
        <BarraProgressoSistema
          rotulo={rotulo}
          estimativaMs={alvo}
          cor={meta.cor}
          detalhe={'medindo o tempo da consulta'}
        />
        <div className="mt-1 text-[10px] text-gray-400">
          {etapa === 'produtos'
            ? 'Calculando os produtos do grupo no ERP. A primeira vez leva ~1 min; depois fica em cache.'
            : etapa === 'subgrupos'
              ? 'Buscando os subgrupos do grupo selecionado.'
              : 'Calculando os grupos com os TOPs 1101/1154/1156. A primeira abertura do mês custa ~1 min; depois fica em cache.'}
        </div>
      </div>
    )
  }

  const nivelAtual = grupoAberto ? 3 : paiAberto ? 2 : 1

  /**
   * DRILLDOWN PADRÃO — item 0 (01/12/2026)
   * =======================================
   * O Desempenho/CMV tem 3 níveis (loja/conjunto → grupo pai → subgrupo →
   * produtos). Usei o `DrilldownModal` comum para herdar: fundo opaco, tela
   * cheia, trilha clicável, barra com % e clique simples.
   */
  const trilha: TrilhaItem[] = [
    {
      label: meta.titulo,
      onClick:
        nivelAtual > 1
          ? () => {
              setPaiAberto(null)
              setGrupoAberto(null)
            }
          : undefined,
    },
  ]
  if (paiAberto && nivelAtual >= 2) {
    trilha.push({
      label: paiAberto.grupo || 'Grupo',
      onClick: nivelAtual > 2 ? () => setGrupoAberto(null) : undefined,
    })
  }
  if (grupoAberto && nivelAtual >= 3) {
    trilha.push({ label: grupoAberto.grupo || 'Subgrupo' })
  }

  const voltarNivel = () => {
    if (grupoAberto) setGrupoAberto(null)
    else if (paiAberto) setPaiAberto(null)
    else onFechar()
  }

  return (
    <DrilldownModal
      titulo={meta.titulo}
      subtitulo={`Casafruti · ${periodo} · A.A ${comparativos?.aa || '—'} · M.A ${comparativos?.ma || '—'}${deCache ? ' · cache' : ''}`}
      trilha={trilha}
      onVoltar={nivelAtual > 1 ? voltarNivel : undefined}
      onFechar={onFechar}
      carregando={carregandoN1}
      rotuloCarregando={'Carregando ' + meta.titulo.toLowerCase() + '…'}
      erro={erroN1 || ''}
    >
      <div>
        <div className="flex items-center gap-1.5 mt-2 text-[11px] flex-wrap">
          <button
            type="button"
            onClick={voltarParaPais}
            disabled={nivelAtual === 1}
            className={cn(
              'h-6 px-2 rounded border inline-flex items-center gap-1',
              nivelAtual === 1
                ? 'text-gray-400 border-gray-200 cursor-default'
                : 'text-gray-700 hover:bg-gray-50',
            )}
            style={nivelAtual === 1 ? undefined : { borderColor: '#d1d5db' }}
          >
            <ArrowLeft className="h-3 w-3" />
            Grupos
          </button>
          {paiAberto && (
            <>
              <span className="text-gray-300">/</span>
              <button
                type="button"
                onClick={voltarParaSubgrupos}
                disabled={nivelAtual === 2}
                className={cn(
                  'h-6 px-2 rounded border inline-flex items-center gap-1 max-w-[220px]',
                  nivelAtual === 2
                    ? 'text-gray-900 font-semibold cursor-default bg-gray-50'
                    : 'text-gray-700 hover:bg-gray-50',
                )}
                style={{ borderColor: '#d1d5db' }}
              >
                <span className="truncate">{paiAberto.grupo}</span>
              </button>
            </>
          )}
          {grupoAberto && (
            <>
              <span className="text-gray-300">/</span>
              <span className="h-6 px-2 rounded border border-gray-300 inline-flex items-center bg-gray-50 text-gray-900 font-semibold max-w-[220px]">
                <span className="truncate">{grupoAberto.grupo}</span>
              </span>
            </>
          )}
          {nivelAtual > 1 && (
            <span className="text-[10px] text-gray-400 ml-1">
              duplo clique desce · este caminho volta
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {ocupado && (
          <BarraProgressoEtapa
            rotulo={
              carregandoProd
                ? 'Carregando produtos do subgrupo…'
                : carregandoSub
                  ? 'Carregando subgrupos…'
                  : 'Calculando os grupos pai…'
            }
            etapa={carregandoProd ? 'produtos' : carregandoSub ? 'subgrupos' : 'pai'}
          />
        )}

        {erroN1 && (
          <div className="m-3 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
            {erroN1}
          </div>
        )}

        {!carregandoN1 && !erroN1 && (
          <div className="px-3 pb-3">
            {erroSub && (
              <div className="m-2 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                {erroSub}
              </div>
            )}
            {!carregandoSub && (
              <GridConfiguravel
                /*
                 * KEY POR NÍVEL — 13/12/2026
                 * ==========================
                 * O `id` muda quando o drill-down abre o nível 2, mas sem
                 * `key` o React reaproveita a MESMA instância: os `useState`
                 * não releem e a grade herda a ordem/largura do nível
                 * anterior. Com a `key`, o nível novo monta do zero e lê a
                 * configuração que é dele.
                 */
                key={'grid-grupos-' + tipo + '-' + (paiAberto ? 'f' + paiAberto.codgrupo : 'p')}
                generico={null as unknown as GrupoDes}
                id={'casafruti-grupos-' + tipo + '-' + (paiAberto ? 'f' + paiAberto.codgrupo : 'p')}
                linhas={listaAtiva}
                alturaMax={520}
                chaveLinha={(g) => String(g.codgrupo) + '-' + (paiAberto ? 'f' : 'p')}
                vazio="Nenhum grupo com movimento no período."
                onDoubleClickLinha={(g) => {
                  if (paiAberto) void abrirProdutos(g)
                  else void abrirSubgrupos(g)
                }}
                rodape={
                  <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb' }}>
                    <td className="px-2 py-2 text-[10.5px] font-bold text-gray-700">
                      TOTAL ({listaAtiva.length} {paiAberto ? 'subgrupos' : 'grupos'})
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-600">
                      100,00%
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-bold text-gray-900">
                      {fmt(totMes)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-gray-600">
                      {fmt(totAA)}
                    </td>
                    <td className="px-2 py-2 text-right">{varTxtCor(varDe(totMes, totAA))}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-gray-600">
                      {fmt(totMA)}
                    </td>
                    <td className="px-2 py-2 text-right">{varTxtCor(varDe(totMes, totMA))}</td>
                  </tr>
                }
                colunas={colunasGrupo}
              />
            )}
          </div>
        )}

        {grupoAberto && (
          <div
            className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4"
            onClick={voltarParaSubgrupos}
          >
            <div
              className={cn(
                'bg-white w-full flex flex-col shadow-2xl overflow-hidden',
                prodTelaCheia
                  ? 'max-w-none h-screen rounded-none'
                  : 'max-w-[1240px] max-h-[90vh] rounded-lg',
              )}
              onClick={(ev) => ev.stopPropagation()}
            >
              <div
                className="px-4 py-3 border-b shrink-0 flex items-start justify-between gap-2"
                style={{ borderColor: '#e5e7eb' }}
              >
                <div className="min-w-0">
                  <h4 className="text-[14px] font-bold text-gray-900">
                    Produtos · {grupoAberto.grupo}
                  </h4>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {meta.titulo} · Casafruti · {periodo}
                    {produtos && (
                      <span className="ml-1 text-gray-400">
                        · {num(produtos.length, 0)} produtos
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setProdTelaCheia((v) => !v)}
                    className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
                    title={prodTelaCheia ? 'Restaurar' : 'Tela cheia'}
                  >
                    {prodTelaCheia ? (
                      <Minimize2 className="h-4 w-4" />
                    ) : (
                      <Maximize2 className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={voltarParaSubgrupos}
                    className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
                    title="Voltar aos subgrupos"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                className="px-4 py-1.5 border-b flex items-center gap-2 text-[10.5px] shrink-0"
                style={{ borderColor: '#f3f4f6' }}
              >
                <button
                  type="button"
                  onClick={voltarParaSubgrupos}
                  className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900 underline"
                >
                  <ArrowLeft className="h-3 w-3" />
                  voltar aos subgrupos de {paiAberto?.grupo || 'grupo'}
                </button>
              </div>

              <div className="flex-1 overflow-auto px-3 pb-3">
                {carregandoProd && (
                  <BarraProgressoEtapa rotulo="Carregando produtos…" etapa="produtos" />
                )}
                {erroProd && (
                  <div className="m-2 p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                    {erroProd}
                  </div>
                )}
                {!carregandoProd && produtos && (
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'casafruti-produtos-' + tipo}
                    linhas={produtos}
                    alturaMax={prodTelaCheia ? 640 : 420}
                    chaveLinha={(p) => String(p.codprod)}
                    vazio="Nenhum produto no período."
                    rodapePorColuna={rodapeProdutos}
                    colunas={colunasProduto}
                  />
                )}
              </div>

              <div
                className="px-4 py-2 border-t shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10.5px]"
                style={{ borderColor: '#e5e7eb', background: '#fafafa' }}
              >
                <div className="text-left">
                  <span className="text-gray-500">M.A ({comparativos?.ma || '—'}): </span>
                  <span className="font-semibold text-gray-800 tabular-nums">{fmt(totProdMA)}</span>
                  <span
                    className="ml-1 font-semibold tabular-nums"
                    style={{ color: varColor(varDe(totProdMes, totProdMA)) }}
                  >
                    {varTxt(varDe(totProdMes, totProdMA))}
                  </span>
                </div>
                <div className="text-center text-gray-500">
                  Mês:{' '}
                  <span className="font-semibold text-gray-900 tabular-nums">
                    {fmt(totProdMes)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-gray-500">A.A ({comparativos?.aa || '—'}): </span>
                  <span className="font-semibold text-gray-800 tabular-nums">{fmt(totProdAA)}</span>
                  <span
                    className="ml-1 font-semibold tabular-nums"
                    style={{ color: varColor(varDe(totProdMes, totProdAA)) }}
                  >
                    {varTxt(varDe(totProdMes, totProdAA))}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DrilldownModal>
  )
}
