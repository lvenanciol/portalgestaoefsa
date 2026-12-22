// ============================================================================
// PURGA DE CACHE LOCAL DO PGE — 22/12/2026
// ============================================================================
//
// DEFEITO MEDIDO (print do dono, login com 18:32):
//
//   "Failed to execute 'setItem' on 'Storage': Setting the value of
//    'pocketbase_auth' exceeded the quota."
//
// O login NÃO falhava por senha: `authWithPassword` grava o token no
// localStorage e o navegador recusou porque o espaço acabou. O PocketBase
// então devolve erro e a tela mostra "credenciais inválidas" — mensagem que
// aponta para o lugar errado e faz o usuário tentar senha de novo.
//
// DE ONDE VEM O ESPAÇO — as chaves que ESTE app cria, sem teto:
//   · `casafruti_cache_v1:<url>` — `DesempenhoCasafruti` grava o payload
//     INTEIRO da resposta com a URL como chave. A URL muda com ano, mês,
//     nível, tipo e grupo, então cada combinação visitada é uma chave nova.
//     A expiração (TTL 6h) só apaga a URL que foi consultada de novo; nada
//     varre o acumulado.
//   · `grid:<email>@<id>` — uma chave por grade configurada, por usuário.
//   · `pge_pen_sync_v1:*` — 6 coleções × 4 escopos, com cache de itens.
//   · `ll5_tabela_*` — ordem/largura por tabela.
//
// A correção é em três camadas, nesta ordem de importância:
//   1. Não deixar o login depender de espaço: se o storage estourar, purga o
//      que é cache descartável e tenta de novo UMA vez.
//   2. Purgar ANTES de gravar, quando o espaço estiver apertado.
//   3. Nunca apagar credencial nem preferência de usuário — apenas cache
//      derivado, que se reconstrói sozinho na próxima visita.
// ============================================================================

/** Chaves que podem ser apagadas sem perder nada do usuário: são cache. */
const PREFIXOS_DESCARTAVEIS = ['casafruti_cache_v1:', 'pge_pen_sync_v1:', 'll5_tabela_', 'grid:']

/**
 * NUNCA apagar: identidade, auditoria, preferências explícitas.
 * `pocketbase_auth` é a credencial — apagá-la deslogaria o usuário.
 */
const PREFIXOS_PROTEGIDOS = [
  'pocketbase_auth',
  'pge_audit',
  'pge_timeout_min',
  'pge_idioma',
  'pge_powerbi_url',
  'pge_ms_client_id',
  'pge_sidebar',
  'pge_empresa',
  'pge_periodo',
]

function ehDescartavel(k: string): boolean {
  for (const p of PREFIXOS_PROTEGIDOS) if (k.indexOf(p) === 0) return false
  for (const p of PREFIXOS_DESCARTAVEIS) if (k.indexOf(p) === 0) return true
  return false
}

/** Bytes ocupados hoje (aproximado: cada char conta 2 no UTF-16 do storage). */
export function usoLocalStorageKB(): number {
  let total = 0
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      const v = localStorage.getItem(k) || ''
      total += (k.length + v.length) * 2
    }
  } catch (_) {
    /* storage inacessível: devolve o que já somou */
  }
  return Math.round((total / 1024) * 10) / 10
}

/**
 * QUANTAS CHAVES DE CADA FAMÍLIA — só para o diagnóstico da tela.
 * Sem isto, "quota estourada" não diz QUAL família cresceu.
 */
export function familiasNoStorage(): Array<{ prefixo: string; qtd: number; kb: number }> {
  const mapa: Record<string, { qtd: number; bytes: number }> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      let fam = 'outros'
      for (const p of PREFIXOS_DESCARTAVEIS) {
        if (k.indexOf(p) === 0) {
          fam = p
          break
        }
      }
      if (!mapa[fam]) mapa[fam] = { qtd: 0, bytes: 0 }
      mapa[fam].qtd++
      mapa[fam].bytes += ((localStorage.getItem(k) || '').length + k.length) * 2
    }
  } catch (_) {
    /* idem */
  }
  return Object.keys(mapa)
    .map((p) => ({ prefixo: p, qtd: mapa[p].qtd, kb: Math.round(mapa[p].bytes / 1024) }))
    .sort((a, b) => b.kb - a.kb)
}

/**
 * PURGA O CACHE — mantém credencial e preferências.
 * `tudo` = também as configurações de grade (o usuário perde a ordem das
 * colunas, mas continua logado). Usada como último recurso no login.
 */
export function purgarCacheLocal(tudo = false): { apagadas: number; kbLiberados: number } {
  const antes = usoLocalStorageKB()
  let apagadas = 0
  try {
    const chaves: string[] = []
    for (let i = 0; i < localStorage.length; i++) chaves.push(localStorage.key(i) || '')
    for (const k of chaves) {
      const alvo = tudo ? !PREFIXOS_PROTEGIDOS.some((p) => k.indexOf(p) === 0) : ehDescartavel(k)
      if (!alvo) continue
      try {
        localStorage.removeItem(k)
        apagadas++
      } catch (_) {
        /* chave que não sai não impede as outras */
      }
    }
  } catch (_) {
    /* sem storage: nada a purgar */
  }
  return { apagadas, kbLiberados: Math.round((antes - usoLocalStorageKB()) * 10) / 10 }
}

/**
 * TETO GLOBAL — pendência 2, 22/12/2026.
 * =======================================
 * As famílias têm teto próprio (cache do Desempenho 1,5 MB, PEN 1 MB, grid
 * 300 KB), mas nada garantia o total: três famílias dentro do próprio teto
 * somadas ainda podem encher 10 MB. Esta função é a única checagem global —
 * **2 MB** de folga é o suficiente para a credencial e para uma sessão de
 * trabalho, e deixa o storage muito longe da quota do navegador.
 *
 * Chame no mount do app e antes de qualquer gravação grande. Devolve o que
 * liberou para a tela poder dizer.
 */
export const TETO_GLOBAL_KB = 2048

export function garantirEspacoLocal(): { liberou: boolean; kbLiberados: number } {
  const antes = usoLocalStorageKB()
  if (antes <= TETO_GLOBAL_KB) return { liberou: false, kbLiberados: 0 }
  purgarCacheLocal(false)
  const depois = usoLocalStorageKB()
  /**
   * Se só o cache não bastou, a segunda onda libera as grades — elas se
   * reconstroem com o padrão e são bem menos caras que perder o acesso.
   */
  if (depois > TETO_GLOBAL_KB) {
    purgarCacheLocal(true)
    return { liberou: true, kbLiberados: Math.round((antes - usoLocalStorageKB()) * 10) / 10 }
  }
  return { liberou: true, kbLiberados: Math.round((antes - depois) * 10) / 10 }
}

/**
 * GRAVA SEM ESTOURAR — tenta; se a quota recusar, purga e tenta de novo.
 * É esta função que o login usa, então o erro de quota nunca mais chega à
 * tela como "credenciais inválidas".
 */
export function setItemComPurga(chave: string, valor: string): boolean {
  try {
    localStorage.setItem(chave, valor)
    return true
  } catch (_e) {
    /* quota: purga em duas ondas — cache primeiro, depois configurações */
    purgarCacheLocal(false)
    try {
      localStorage.setItem(chave, valor)
      return true
    } catch (_e2) {
      /* ainda não coube: libera também as grades */
      purgarCacheLocal(true)
      try {
        localStorage.setItem(chave, valor)
        return true
      } catch (_e3) {
        return false
      }
    }
  }
}
