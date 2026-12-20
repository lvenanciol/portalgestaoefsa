/**
 * VÍNCULO COLUNA → TIPO, CONFIGURÁVEL — 20/12/2026
 * ================================================
 * DECISÃO DO DONO (20/12/2026): "você quer que o menu de colunas permita
 * reclassificar qualquer coluna em Receitas/Despesas/CMV/Capex — substituindo
 * o mapa fixo por um configurável e salvo somente pelo admin? SIM"
 *
 * ANTES: `PREFIXOS_TIPO` no CardFluxoCaixa era um mapa FIXO no código —
 * `receita_`/`efvcasa_` → Receitas, `desp_` → Despesas, `merc_` → CMV. Coluna
 * nova no backend só aparecia no filtro certo se o prefixo coincidisse, e não
 * havia como o dono discordar da classificação.
 *
 * AGORA: o mapa é DADO. O que está salvo manda; o prefixo continua como
 * PADRÃO para toda coluna que ninguém reclassificou — assim nada muda para
 * quem nunca abrir o editor, e coluna nova no backend já nasce no lugar certo.
 *
 * ONDE VIVE: `localStorage`, por usuário e por card, na mesma família do
 * filtro memorizado (`casafruti_filtro_v1:<card>`) e do tipo do fluxo
 * (`casafruti_tipofluxo_v1`). Não é preferência de sistema: é a leitura de
 * quem está olhando a tela, e cada usuário vê o seu.
 *
 * QUEM SALVA: só o admin. A tela esconde o editor para quem não é do grupo
 * Admin; a gravação também recusa, para o caso de alguém chamar a função
 * direto. Não é fronteira de segurança (o dado é local no navegador), é a
 * regra que o dono fixou: a classificação é dele, não de cada usuário.
 */

export type TipoColuna = 'receitas' | 'despesas' | 'cmv' | 'capex'

export const TIPOS_COLUNA: { id: TipoColuna; rotulo: string }[] = [
  { id: 'receitas', rotulo: 'Receitas' },
  { id: 'despesas', rotulo: 'Despesas' },
  { id: 'cmv', rotulo: 'CMV' },
  { id: 'capex', rotulo: 'Capex' },
]

const PREFIXO_CHAVE = 'casafruti_vinculotipo_v1:'

type Mapa = Record<string, TipoColuna>

function chave(card: string): string {
  return PREFIXO_CHAVE + card
}

/** lê o mapa salvo; objeto vazio quando não há nada (ou o valor está corrompido) */
export function lerVinculos(card: string): Mapa {
  try {
    const raw = window.localStorage.getItem(chave(card))
    if (!raw) return {}
    const obj = JSON.parse(raw)
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
    const out: Mapa = {}
    for (const k of Object.keys(obj)) {
      const v = (obj as any)[k]
      /* só entram valores conhecidos: lixo no localStorage não vira filtro */
      if (v === 'receitas' || v === 'despesas' || v === 'cmv' || v === 'capex') {
        out[k] = v
      }
    }
    return out
  } catch (_) {
    return {}
  }
}

/**
 * grava um vínculo. `ehAdmin` é obrigatório e explícito — não há caminho que
 * grave sem ele, e a recusa é silenciosa na tela (o editor nem aparece).
 * Passar `null` como tipo REMOVE o vínculo e a coluna volta ao prefixo.
 */
export function salvarVinculo(
  card: string,
  chaveColuna: string,
  tipo: TipoColuna | null,
  ehAdmin: boolean,
): boolean {
  if (!ehAdmin) return false
  try {
    const mapa = lerVinculos(card)
    if (tipo) mapa[chaveColuna] = tipo
    else delete mapa[chaveColuna]
    window.localStorage.setItem(chave(card), JSON.stringify(mapa))
    return true
  } catch (_) {
    return false
  }
}

/**
 * O TIPO EFETIVO DE UMA COLUNA — vínculo salvo primeiro, prefixo depois.
 * Devolve `null` quando a coluna não pertence a tipo nenhum (dia, semana,
 * saldo, os totais "geral"): essas são sempre visíveis e não entram no filtro.
 */
export function tipoDaColuna(
  chaveColuna: string,
  vinculos: Mapa,
  prefixos: Record<string, string[]>,
  sempre: string[],
): TipoColuna | null {
  if (sempre.indexOf(chaveColuna) >= 0) return null
  const salvo = vinculos[chaveColuna]
  if (salvo) return salvo
  for (const t of Object.keys(prefixos)) {
    if (prefixos[t].some((p) => chaveColuna.indexOf(p) === 0)) return t as TipoColuna
  }
  return null
}

/** avisa as telas abertas quando o mapa muda (mesmo padrão do `pge:grid-config`) */
export const EVENTO_VINCULO = 'pge:vinculo-tipo'

export function avisarMudancaVinculo() {
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_VINCULO))
  } catch (_) {
    /* navegador sem CustomEvent: as telas releem no próximo mount */
  }
}
