import pb from '@/lib/pocketbase/client'
import {
  penDataset,
  type PenDataset,
  type PenCompany,
  type PenObjective,
  type PenKpi,
  type PenInitiative,
  type PenCause,
  type PenRisk,
  type CompanyScopeId,
  type CompanyId,
} from './mock'

// ============================================================================
// FASE 3.1 — CAMADA DE DADOS REAL DO /pen
//
// Contrato: expõe a MESMA interface `PenDataset` do mock. A tela não sabe se
// veio do banco ou do mock — só consome o tipo.
//
// SINCRONIZAÇÃO INCREMENTAL (exigência da fase):
//   · cada coleção pen_* tem `updated` (AutodateField)
//   · guardamos o maior `updated` já visto por coleção+escopo
//   · o próximo carregamento pede SÓ o que mudou:
//        filter: updated > "<ultima marca>" && company_id = "<escopo>"
//   · PROIBIDO full refresh: só há varredura completa quando não existe marca
//     (primeira carga). Depois disso, sempre incremental.
//
// ESTADO POR BLOCO: cada consulta resolve/erre sozinha. Um erro em pen_kpi
// não derruba o Cockpit inteiro — o bloco mostra erro e os outros renderizam.
// ============================================================================

/** Chave de coleção do módulo. */
export type Colecao =
  | 'pen_company'
  | 'pen_cycle'
  | 'pen_objective'
  | 'pen_kpi'
  | 'pen_initiative'
  | 'pen_cause'
  | 'pen_risk'

/** Resultado de um bloco: dado, carregando ou erro — nunca os três. */
export interface Bloco<T> {
  dados: T[]
  carregando: boolean
  erro: string | null
  /** true quando veio do banco; false quando caiu no fallback do mock */
  fonte: 'banco' | 'mock'
}

export function blocoVazio<T>(): Bloco<T> {
  return { dados: [], carregando: true, erro: null, fonte: 'banco' }
}

// ---------------------------------------------------------------------------
// marcas de sincronização (por escopo)
// ---------------------------------------------------------------------------

const PREFIXO = 'pge_pen_sync_v1'

function chaveMarca(c: Colecao, escopo: CompanyScopeId): string {
  return `${PREFIXO}:${c}:${escopo}`
}

function lerMarca(c: Colecao, escopo: CompanyScopeId): string | null {
  try {
    return localStorage.getItem(chaveMarca(c, escopo))
  } catch (_e) {
    return null
  }
}

function gravarMarca(c: Colecao, escopo: CompanyScopeId, valor: string) {
  try {
    localStorage.setItem(chaveMarca(c, escopo), valor)
  } catch (_e) {
    /* sem storage: próxima carga será completa */
  }
}

/** Zera as marcas: força ressincronização completa no próximo load. */
export function invalidarSincronizacao() {
  try {
    const remover: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      // remove marcas E caches: com marca zerada e cache cheio, o próximo load
      // pediria tudo de novo e duplicaria — os dois andam juntos.
      if (k && k.indexOf(PREFIXO) === 0) remover.push(k)
    }
    for (const k of remover) localStorage.removeItem(k)
  } catch (_e) {
    /* nada a fazer */
  }
}

// ---------------------------------------------------------------------------
// consulta incremental
// ---------------------------------------------------------------------------

/**
 * Busca uma coleção de forma INCREMENTAL.
 *
 * `escopo === 'all'` não filtra por empresa (o consolidado usa todas).
 * Retorna o que mudou desde a última marca. Nunca faz full refresh depois da
 * primeira carga.
 */
/**
 * CACHE LOCAL POR COLEÇÃO+ESCOPO.
 *
 * 18/11/2026 — DEFEITO GRAVE ENCONTRADO COM A TELA NO AR: eu tratava o DELTA
 * como se fosse o estado. A segunda carga (incremental) devolvia só os
 * registros alterados; os não alterados DESAPARECIAM da tela — receita virou
 * "—", iniciativas "0 de 0", e o card da empresa mostrou "extrafruti"
 * minúsculo porque o bloco de empresas veio vazio.
 *
 * Incremental correto = SNAPSHOT local + aplicação do delta por `id`. O delta
 * continua sendo o único tráfego depois da primeira carga (proibido full
 * refresh), mas a tela sempre lê o estado completo do cache.
 */
function chaveCache(c: Colecao, escopo: CompanyScopeId): string {
  return `${PREFIXO}:cache:${c}:${escopo}`
}

function lerCache<T>(c: Colecao, escopo: CompanyScopeId): T[] {
  try {
    const raw = localStorage.getItem(chaveCache(c, escopo))
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch (_e) {
    return []
  }
}

/**
 * CACHE DO PEN COM TETO — pendência 1, 22/12/2026.
 * ================================================
 * `chaveCache(c, escopo)` = `pge_pen_sync_v1:cache:<colecao>:<escopo>`, com
 * 6 coleções × 4 escopos (`all`, `extrafruti`, `casafruti`, `foldbox`) = até
 * **24 chaves**, cada uma com os itens inteiros. Não tinha teto nem poda:
 * a família só crescia conforme o usuário trocava de empresa no PEN.
 *
 * A purga do login (`purga-storage.ts`) já cobre quando o storage enche, mas
 * isso é o bombeiro. Aqui é o freio: o cache do PEN é derivado do banco e
 * pode ser jogado fora a qualquer momento — a próxima abertura recarrega.
 *
 * TETO: 1 MB somando a família. Passando disso, as chaves MAIS ANTIGAS saem
 * (as marcas de sincronização ficam, para o incremental não perder a
 * referência de "o que já tenho").
 */
const MAX_KB_PEN_CACHE = 1024

function chavesCachePen(): Array<{ k: string; bytes: number }> {
  const out: Array<{ k: string; bytes: number }> = []
  try {
    const alvo = ':cache:'
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      // só a família de CACHE: as marcas (`pge_pen_sync_v1:<col>:<escopo>`)
      // não têm `:cache:` e não entram na poda
      if (k.indexOf('pge_pen_sync_v1') !== 0 || k.indexOf(alvo) < 0) continue
      const v = localStorage.getItem(k) || ''
      out.push({ k, bytes: (k.length + v.length) * 2 })
    }
  } catch (_e) {
    /* storage inacessível */
  }
  return out
}

/** mantém a família abaixo do teto; devolve quantas saíram */
function podarCachePen(): number {
  try {
    const atuais = chavesCachePen()
    let kb = atuais.reduce((s, x) => s + x.bytes, 0) / 1024
    if (kb <= MAX_KB_PEN_CACHE) return 0
    /**
     * Sem timestamp por chave, a ordem de remoção é a de inserção do storage
     * (que é a ordem em que as chaves foram criadas neste navegador). É
     * suficiente: qualquer uma que saia é reconstruída do banco.
     */
    let removidas = 0
    for (const item of atuais) {
      if (kb <= MAX_KB_PEN_CACHE) break
      localStorage.removeItem(item.k)
      kb -= item.bytes / 1024
      removidas++
    }
    return removidas
  } catch (_e) {
    return 0
  }
}

function gravarCache<T>(c: Colecao, escopo: CompanyScopeId, itens: T[]) {
  const chave = chaveCache(c, escopo)
  let valor = ''
  try {
    valor = JSON.stringify(itens)
  } catch (_e) {
    return
  }
  /**
   * Uma única entrada acima do teto não é gravada: ocuparia a família
   * inteira e seria podada na chamada seguinte — gravar seria só gastar.
   */
  if ((chave.length + valor.length) * 2 > MAX_KB_PEN_CACHE * 1024) return
  try {
    podarCachePen()
    localStorage.setItem(chave, valor)
  } catch (_e) {
    /**
     * QUOTA: joga fora a família de cache do PEN (é a maior e a mais
     * descartável que este módulo controla) e tenta uma vez. Se ainda não
     * couber, não grava — a próxima carga vai ao banco.
     */
    try {
      for (const item of chavesCachePen()) localStorage.removeItem(item.k)
      localStorage.setItem(chave, valor)
    } catch (_e2) {
      /* sem espaço: próxima carga completa */
    }
  }
}

async function buscarIncremental<T extends { id: string; updated: string }>(
  colecao: Colecao,
  escopo: CompanyScopeId,
): Promise<{ itens: T[]; completo: boolean }> {
  const cache = lerCache<T>(colecao, escopo)
  // 18/11/2026 — se existe marca mas o CACHE está vazio (usuário que já tinha
  // marca de uma versão anterior sem cache), um incremental devolveria só o
  // delta e a tela ficaria vazia para sempre. Nesse caso a marca é descartada
  // e a carga é completa UMA vez; a partir daí volta a ser incremental.
  const marca = cache.length ? lerMarca(colecao, escopo) : null

  // filtros: escopo de empresa + marca temporal
  const partes: string[] = []
  if (escopo !== 'all') {
    // pen_company guarda a própria empresa; demais também têm company_id
    partes.push(`company_id = "${escopo}"`)
  }
  if (marca) {
    // incremental: só o que mudou
    partes.push(`updated > "${marca}"`)
  }
  const filtro = partes.join(' && ')

  const opcoes: any = { sort: 'updated' }
  if (filtro) opcoes.filter = filtro

  const delta = (await pb.collection(colecao).getFullList(opcoes)) as T[]

  // aplica o delta sobre o snapshot, por id (upsert)
  const mapa = new Map<string, T>()
  for (const r of cache) mapa.set(String(r.id), r)
  for (const r of delta) mapa.set(String(r.id), r)

  const estado = Array.from(mapa.values())
  gravarCache(colecao, escopo, estado)

  // a marca avança com o maior updated já visto (do delta OU do snapshot)
  let maior = marca || ''
  for (const r of estado) {
    const u = String(r.updated || '')
    if (u && u > maior) maior = u
  }
  if (maior && maior !== marca) gravarMarca(colecao, escopo, maior)

  return { itens: estado, completo: !marca }
}

// ---------------------------------------------------------------------------
// conversão registro → tipo do contrato
// ---------------------------------------------------------------------------

function num(v: any, padrao: number | null = null): number | null {
  if (v === null || v === undefined || v === '') return padrao
  const n = Number(v)
  return Number.isNaN(n) ? padrao : n
}

function txt(v: any, padrao = ''): string {
  return v === null || v === undefined ? padrao : String(v)
}

function paraCompany(r: any): PenCompany {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    nome: txt(r.nome),
    sigla: txt(r.sigla),
    receita: num(r.receita),
    ebitda_pct: num(r.ebitda_pct),
    headcount: num(r.headcount),
  }
}

function paraObjective(r: any): PenObjective {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    titulo: txt(r.titulo),
    descricao: txt(r.descricao),
    perspectiva: txt(r.perspectiva, 'financeira') as any,
    owner_id: txt(r.owner_id),
    baseline: num(r.baseline),
    target: num(r.target),
    polarity: (txt(r.polarity, 'up') === 'down' ? 'down' : 'up') as any,
    weight: num(r.weight, 0) as number,
    status: txt(r.status, 'em_andamento') as any,
    realizado: num(r.realizado),
  }
}

function paraKpi(r: any): PenKpi {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    nome: txt(r.nome),
    unidade: txt(r.unidade),
    frequencia: txt(r.frequencia, 'mensal') as any,
    owner_id: txt(r.owner_id),
    objetivo_id: txt(r.objetivo_id),
    baseline: num(r.baseline),
    target: num(r.target),
    polarity: (txt(r.polarity, 'up') === 'down' ? 'down' : 'up') as any,
    weight: num(r.weight, 0) as number,
    status: txt(r.status, 'em_andamento') as any,
    realizado: num(r.realizado),
  }
}

function paraInitiative(r: any): PenInitiative {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    titulo: txt(r.titulo),
    descricao: txt(r.descricao),
    owner_id: txt(r.owner_id),
    objetivo_id: txt(r.objetivo_id),
    prazo: txt(r.prazo),
    baseline: num(r.baseline),
    target: num(r.target),
    polarity: (txt(r.polarity, 'up') === 'down' ? 'down' : 'up') as any,
    weight: num(r.weight, 0) as number,
    status: txt(r.status, 'em_andamento') as any,
    progresso: num(r.progresso),
    // Fase 2.6 — 5W2H, GUT e janela (migração 078)
    w_what: txt(r.w_what),
    w_why: txt(r.w_why),
    w_where: txt(r.w_where),
    w_how: txt(r.w_how),
    w_howmuch: num(r.w_howmuch),
    inicio: txt(r.inicio),
    gut_g: num(r.gut_g),
    gut_u: num(r.gut_u),
    gut_t: num(r.gut_t),
  }
}

function paraCause(r: any): PenCause {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    descricao: txt(r.descricao),
    categoria: txt(r.categoria, 'metodo') as any,
    causa_raiz: r.causa_raiz === true,
    owner_id: txt(r.owner_id),
    desvio_id: txt(r.desvio_id),
  }
}

function paraRisk(r: any): PenRisk {
  return {
    id: r.id,
    workspace_id: txt(r.workspace_id),
    company_id: txt(r.company_id) as CompanyId,
    cycle_id: txt(r.cycle_id, 'ciclo-2026') as any,
    created: txt(r.created),
    updated: txt(r.updated),
    titulo: txt(r.titulo),
    tipo: txt(r.tipo, 'risco') as any,
    descricao: txt(r.descricao),
    probabilidade: txt(r.probabilidade, 'medio') as any,
    impacto: txt(r.impacto, 'medio') as any,
    mitigacao: txt(r.mitigacao),
    owner_id: txt(r.owner_id),
  }
}

// ---------------------------------------------------------------------------
// carregamento por bloco
// ---------------------------------------------------------------------------

export interface PenDados {
  companies: Bloco<PenCompany>
  objectives: Bloco<PenObjective>
  kpis: Bloco<PenKpi>
  initiatives: Bloco<PenInitiative>
  causes: Bloco<PenCause>
  risks: Bloco<PenRisk>
}

function mensagemErro(e: any): string {
  return String(
    e?.response?.data?.message || e?.response?.message || e?.message || 'Falha ao carregar',
  )
}

/**
 * Carrega um bloco. Se o banco falhar, cai no mock daquele bloco e marca
 * `fonte: 'mock'` — a tela mostra aviso, não tela vazia.
 */
async function carregarBloco<T>({
  colecao,
  escopo,
  quandoVazio,
  converter,
  mock,
}: {
  colecao: Colecao
  escopo: CompanyScopeId
  quandoVazio: (itens: any[]) => boolean
  converter: (r: any) => T
  mock: () => T[]
}): Promise<Bloco<T>> {
  try {
    const { itens, completo } = await buscarIncremental<any>(colecao, escopo)

    // primeira carga e banco vazio → fallback explícito para o mock
    if (completo && quandoVazio(itens)) {
      return { dados: mock(), carregando: false, erro: null, fonte: 'mock' }
    }

    return { dados: itens.map(converter), carregando: false, erro: null, fonte: 'banco' }
  } catch (e) {
    return {
      dados: mock(),
      carregando: false,
      erro: mensagemErro(e),
      fonte: 'mock',
    }
  }
}

/**
 * Carrega todos os blocos do /pen em paralelo, cada um independente.
 * Um erro num bloco não impede os outros.
 */
export async function carregarPen(escopo: CompanyScopeId = 'all'): Promise<PenDados> {
  const base = penDataset(escopo)

  const [companies, objectives, kpis, initiatives, causes, risks] = await Promise.all([
    carregarBloco({
      colecao: 'pen_company',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraCompany,
      mock: () => base.companies,
    }),
    carregarBloco({
      colecao: 'pen_objective',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraObjective,
      mock: () => base.objectives,
    }),
    carregarBloco({
      colecao: 'pen_kpi',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraKpi,
      mock: () => base.kpis,
    }),
    carregarBloco({
      colecao: 'pen_initiative',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraInitiative,
      mock: () => base.initiatives,
    }),
    carregarBloco({
      colecao: 'pen_cause',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraCause,
      mock: () => base.causes,
    }),
    carregarBloco({
      colecao: 'pen_risk',
      escopo,
      quandoVazio: (i) => i.length === 0,
      converter: paraRisk,
      mock: () => base.risks,
    }),
  ])

  return { companies, objectives, kpis, initiatives, causes, risks }
}

// ---------------------------------------------------------------------------
// indicadores derivados do dado REAL (mesmos campos do mock)
// ---------------------------------------------------------------------------

export interface TopoReal {
  receita: number | null
  receitaMeta: number | null
  ebitda: number | null
  ebitdaMeta: number | null
  turnover: number | null
  turnoverMeta: number | null
  iniNoPrazo: number
  iniTotal: number
}

const META_RECEITA: Record<CompanyScopeId, number> = {
  all: 218400000,
  extrafruti: 188400000,
  casafruti: 25000000,
  foldbox: 5000000,
}

/** Calcula os 4 KPIs do Cockpit a partir dos blocos carregados. */
export function topoDosDados(d: PenDados): TopoReal {
  const empresas = d.companies.dados
  const receita = empresas.reduce<number | null>(
    (s, c) => (s === null ? (c.receita ?? 0) : s + (c.receita ?? 0)),
    null,
  )

  const eb = d.kpis.dados.find((k) => k.nome.toLowerCase().indexOf('ebitda') >= 0)
  const to = d.kpis.dados.find((k) => k.nome.toLowerCase().indexOf('turnover') >= 0)

  const total = d.initiatives.dados.length
  const noPrazo = d.initiatives.dados.filter((i) => i.status !== 'atrasado').length

  return {
    receita,
    receitaMeta: META_RECEITA.all,
    ebitda: eb?.realizado ?? null,
    ebitdaMeta: eb?.target ?? null,
    turnover: to?.realizado ?? null,
    turnoverMeta: to?.target ?? null,
    iniNoPrazo: noPrazo,
    iniTotal: total,
  }
}

/**
 * Progresso de execução por empresa, a partir do dado carregado.
 *
 * 18/11/2026 — DEFEITO ENCONTRADO COM A TELA NO AR: a versão anterior somava
 * 50% de objetivos + 50% de iniciativas por CONTAGEM, o que dava 80% à
 * Extrafruti sem nenhuma iniciativa concluída — número que não se explicava e
 * ainda pintava o semáforo de "Crítico". Agora pondera pelo `weight` real de
 * cada item (e usa 1 quando não houver peso), então "em execução" pesa o que
 * aquele objetivo vale no plano.
 */
export function progressoDosDados(d: PenDados, companyId: CompanyId): number {
  const objs = d.objectives.dados.filter((o) => o.company_id === companyId)
  const inis = d.initiatives.dados.filter((i) => i.company_id === companyId)
  if (objs.length === 0 && inis.length === 0) return 0

  const peso = (x: { weight: number }) => Number(x.weight) || 1
  const avancado = (s: string) => s === 'concluido' || s === 'em_andamento'

  const pesoTotal = objs.reduce((s, x) => s + peso(x), 0) + inis.reduce((s, x) => s + peso(x), 0)
  if (pesoTotal === 0) return 0

  const pesoOk =
    objs.filter((o) => avancado(o.status)).reduce((s, x) => s + peso(x), 0) +
    inis.filter((i) => avancado(i.status)).reduce((s, x) => s + peso(x), 0)

  return Math.round((pesoOk / pesoTotal) * 1000) / 10
}

/**
 * Atualiza o % concluído de uma iniciativa e grava em pen_audit.
 * Fase 2.6 — "Alterar % concluído grava em pen_audit com usuário, timestamp e
 * justificativa obrigatória".
 *
 * A auditoria é gravada ANTES do update: se o registro de auditoria falhar,
 * nada muda no dado (não pode existir alteração sem rastro).
 */
export async function atualizarProgresso(
  iniciativa: { id: string; titulo: string; progresso: number | null },
  novoProgresso: number,
  justificativa: string,
  usuario: string,
  workspace: string,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const pct = Math.max(0, Math.min(100, Math.round(novoProgresso)))
  if (!justificativa || justificativa.trim().length < 10) {
    return { ok: false, erro: 'A justificativa precisa ter ao menos 10 caracteres.' }
  }

  try {
    await pb.collection('pen_audit').create({
      workspace_id: workspace,
      company_id: '',
      cycle_id: 'ciclo-2026',
      user_id: usuario,
      tabela: 'pen_initiative',
      registro_id: iniciativa.id,
      campo: 'progresso',
      valor_anterior: String(iniciativa.progresso ?? 0),
      valor_novo: String(pct),
      justificativa: justificativa.trim(),
      status: 'alterado',
    })
  } catch (e: any) {
    return {
      ok: false,
      erro:
        'Não foi possível gravar a auditoria: ' +
        String(e?.response?.data?.message || e?.message || 'erro desconhecido'),
    }
  }

  try {
    await pb.collection('pen_initiative').update(iniciativa.id, { progresso: pct })
    return { ok: true }
  } catch (e: any) {
    return {
      ok: false,
      erro: String(e?.response?.data?.message || e?.message || 'Falha ao gravar o progresso'),
    }
  }
}

/** Registra uma exportação em pen_audit (exigência da Fase 3.2). */
export async function registrarExportacao(
  tela: string,
  formato: string,
  escopo: string,
  usuario: string,
): Promise<void> {
  try {
    await pb.collection('pen_audit').create({
      workspace_id: String((pb.authStore.record as any)?.workspace_id || 'ws-pge-001'),
      company_id: '',
      cycle_id: 'ciclo-2026',
      user_id: usuario,
      tabela: 'exportacao',
      registro_id: tela,
      campo: 'formato',
      valor_anterior: '',
      valor_novo: `${formato} · ${escopo}`,
      justificativa: `Exportação de ${tela} (${formato}) para o escopo ${escopo}`,
      status: 'registrado',
    })
  } catch (_e) {
    // o registro de auditoria é importante, mas não pode impedir a exportação
  }
}
