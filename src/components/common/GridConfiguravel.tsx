import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Columns3,
  FileDown,
  GripVertical,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { exportarGrade, type FormatoExport } from '@/lib/exportar-grade'

/**
 * GRADE CONFIGURÁVEL — componente reutilizável (27/11/2026)
 *
 * ITEM 5 DO DONO, quatro comportamentos:
 *   1) reorganizar colunas por clique e arrasto
 *   2) redimensionar largura por arrasto
 *   3) ordenar por clique no cabeçalho
 *   4) seletor para exibir / ocultar / renomear coluna
 *
 * TUDO PERSISTIDO POR USUÁRIO em localStorage, com prefixo `grid:<id>`.
 * A chave `id` separa a configuração de cada grade — a das lojas não interfere
 * na dos grupos de produto.
 *
 * DECISÕES DE IMPLEMENTAÇÃO
 *  · `table-layout: fixed` com `<colgroup>`: a largura de cada coluna é um
 *    número em px que vive no estado, então o arrasto mexe direto no
 *    <col>. Foi o único jeito de o cabeçalho e o corpo ficarem alinhados
 *    (com flex eles desalinham — já corrigi esse bug antes).
 *  · Arrastar coluna usa o drag nativo do HTML, sem biblioteca.
 *  · O arrasto de largura escuta mousemove no document durante o gesto e
 *    solta ao soltar o botão — sem isso o redimensionamento "gruda".
 *  · Renomear é por duplo clique no título, com input inline. Enter confirma,
 *    Esc cancela.
 *  · Ordenação acontece sobre `valorOrdenacao` (número ou texto); coluna sem
 *    esse campo não ordena — evita ordenar por "R$ 1.234,56" como texto.
 */

export interface ColunaGrid<T> {
  /** identificador único e estável — é a chave da configuração salva */
  key: string
  /** rótulo exibido (pode ser renomeado pelo usuário) */
  titulo: string
  /** largura inicial em px */
  largura: number
  /** largura mínima ao arrastar */
  min?: number
  alinhamento?: 'left' | 'right' | 'center'
  /** célula da linha */
  render: (row: T, index: number) => ReactNode
  /** valor usado para ordenar; ausente = coluna não ordenável */
  valorOrdenacao?: (row: T) => number | string | null
  /** não pode ser ocultada (ex.: nome da loja) */
  fixa?: boolean
  className?: string
  /**
   * TOOLTIP DE COMPOSIÇÃO DA COLUNA — 21/12/2026 (TAREFA CASHFLOW b).
   * ===============================================================
   * O DONO: "exibir tooltip da composição dos dados da coluna". Cada coluna
   * que agrega mais de um campo (ex.: Total pago = Merc. pago + Desp. pago)
   * passa a explicar a própria conta em `title` no cabeçalho, sem ocupar
   * espaço na tela nem exigir clique.
   *
   * Fica no componente GENÉRICO de propósito: o mesmo recurso serve às
   * outras grades sem duplicar código.
   */
  tooltip?: string
  /**
   * MENU DE COLUNA DO CABEÇALHO — item a0 (09/12/2026)
   * ==================================================
   * O DONO pediu o menu do Sankhya no canto direito do título da coluna:
   * classificar, filtrar, agrupar e fixar no início da grade.
   *
   * Para FILTRAR e AGRUPAR a grade precisa saber o valor da célula como
   * texto (o `render` devolve ReactNode, não serve para comparar). Quando a
   * coluna quer oferecer filtro/agrupamento, informa aqui.
   */
  valorTexto?: (row: T) => string
  /**
   * TASK CFAT b — 13/12/2026. Ver `valorNumeroDe` abaixo.
   */
  valorNumero?: (row: T) => number | null
  /** permite filtrar esta coluna (default: só se `valorTexto` existir) */
  filtravel?: boolean
  /** permite agrupar por esta coluna */
  agrupavel?: boolean
}

interface ConfigSalva {
  ordem: string[]
  larguras: Record<string, number>
  ocultas: string[]
  /** rótulo renomeado pode ser string (formato antigo) ou {texto, origem} */
  rotulos: Record<string, string | { texto: string; origem: string }>
  ordemAtiva: { key: string; dir: 'asc' | 'desc' } | null
  /**
   * O usuário JÁ ajustou esta grade — 18/12/2026 (TAREFA INVENTÁRIO).
   * ===============================================================
   * O DONO: "ao mudar N1 -> N2 -> N3 -> N2 -> N1 a alteração não está
   * sendo salva".
   *
   * CAUSA MEDIDA: a trava `mexeu` era só um `useRef`. Ela morria quando a
   * grade REMONTAVA — e é exatamente o que o drill-down faz: sai do N2 para o
   * N3 e volta. Ao remontar, `mexeu.current` valia `false`, o PADRÃO do Admin
   * chegava do servidor e sobrescrevia ordem, largura, ocultas e rótulos.
   * Resultado: a alteração "não persistia" mesmo estando gravada.
   *
   * AGORA a trava é GRAVADA junto da configuração: se este usuário já ajustou
   * esta grade, o padrão do Admin nunca mais manda nela.
   */
  personalizada?: boolean
}

const PREFIXO = 'grid:'

/**
 * PERSISTÊNCIA POR USUÁRIO — 02/12/2026
 * ======================================
 * O dono: "personalizações de colunas devem ser persistidas por usuário".
 *
 * ANTES a chave era só `grid:<id-da-grade>`. Numa máquina compartilhada (o
 * balcão, um notebook passado de mão em mão), a ordem e as colunas ocultas de
 * uma pessoa apareciam para a seguinte — e cada uma desfazia o ajuste da
 * outra.
 *
 * AGORA a chave inclui a identidade de quem salvou: `grid:<email>@<id>`.
 * Sem usuário logado, cai numa chave `anon` (não quebra nada, só não separa).
 *
 * Compatibilidade: se não existir a chave nova, tentamos a antiga para não
 * jogar fora a personalização que já estava salva no navegador.
 */
function chaveDoUsuario(id: string): string {
  let quem = 'anon'
  try {
    const u = (window as any).__pgeUserEmail
    if (u) quem = String(u).toLowerCase()
    else {
      const bruto = localStorage.getItem('pocketbase_auth')
      if (bruto) {
        const j = JSON.parse(bruto)
        const e = j?.model?.email || j?.record?.email
        if (e) quem = String(e).toLowerCase()
      }
    }
  } catch (_) {
    /* sem identidade legível: usa anon */
  }
  return quem + '@' + id
}

function carregar(id: string): Partial<ConfigSalva> {
  try {
    const nova = localStorage.getItem(PREFIXO + chaveDoUsuario(id))
    if (nova) return JSON.parse(nova)
    /* migração: personalização antiga sem dono continua valendo */
    const antiga = localStorage.getItem(PREFIXO + id)
    return antiga ? JSON.parse(antiga) : {}
  } catch (_) {
    return {}
  }
}

/**
 * TETO DA FAMÍLIA `grid:` — pendência 3, 22/12/2026.
 * ==================================================
 * `grid:<email>@<id>` é uma chave por GRADE e por USUÁRIO. O PGE tem **114
 * grades**; com poucos usuários personalizando muitas telas, a família vira
 * a maior do storage só com configuração de coluna — e dá para reconstruí-la
 * clicando de novo, ao contrário da credencial.
 *
 * TETO: 300 KB. Passando, saem as chaves que ninguém tocou há mais tempo —
 * para isso cada configuração grava `_em` (timestamp) junto. Configuração
 * antiga sem `_em` conta como a mais velha e sai primeiro, que é o certo:
 * é a que veio de versão anterior e não foi reescrita desde então.
 */
const MAX_KB_GRID = 300

function chavesGrid(): Array<{ k: string; em: number; bytes: number }> {
  const out: Array<{ k: string; em: number; bytes: number }> = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (k.indexOf(PREFIXO) !== 0) continue
      const v = localStorage.getItem(k) || ''
      let em = 0
      try {
        em = Number(JSON.parse(v)?._em) || 0
      } catch (_lixo) {
        /* entrada ilegível conta como a mais antiga */
      }
      out.push({ k, em, bytes: (k.length + v.length) * 2 })
    }
  } catch (_e) {
    /* storage inacessível */
  }
  return out
}

/** mantém a família abaixo do teto, tirando as menos usadas recentemente */
function podarGrid() {
  try {
    const atuais = chavesGrid()
    let kb = atuais.reduce((s, x) => s + x.bytes, 0) / 1024
    if (kb <= MAX_KB_GRID) return
    atuais.sort((a, b) => a.em - b.em)
    for (const item of atuais) {
      if (kb <= MAX_KB_GRID) break
      localStorage.removeItem(item.k)
      kb -= item.bytes / 1024
    }
  } catch (_e) {
    /* nada a podar */
  }
}

function salvar(id: string, cfg: ConfigSalva) {
  try {
    podarGrid()
    /**
     * `_em` marca quando esta grade foi salva por último — é o critério da
     * poda. Fica DENTRO do JSON para não precisar de chave extra por grade.
     * Quem lê a config ignora campos desconhecidos, então não quebra nada.
     */
    localStorage.setItem(PREFIXO + chaveDoUsuario(id), JSON.stringify({ ...cfg, _em: Date.now() }))
  } catch (_) {
    /**
     * QUOTA: a família `grid:` é configuração de coluna — descartável e
     * reconstruível. Libera a família inteira e tenta uma vez; se ainda não
     * couber, segue sem persistir (a tela funciona com o padrão).
     */
    try {
      for (const item of chavesGrid()) localStorage.removeItem(item.k)
      localStorage.setItem(
        PREFIXO + chaveDoUsuario(id),
        JSON.stringify({ ...cfg, _em: Date.now() }),
      )
    } catch (_e2) {
      /* localStorage indisponível — segue sem persistir */
    }
  }
  // se quem personalizou é o ADMIN, essa config vira o PADRÃO de todos
  //
  // Antes a condição era o e-mail `lvenanciol@gmail.com` fixo no código. Isso
  // funciona enquanto ele for o único Admin — mas trava o recurso no dia em
  // que a conta mudar, e a coleção fica congelada (114 grades gravadas, nenhuma
  // atualização possível). MEDIDO em 14/12/2026: ele É o único do grupo Admin
  // (os outros 8 usuários são Suprimentos), então nada está quebrado hoje; a
  // trava só não pode ficar amarrada a uma pessoa.
  //
  // Agora vale para QUALQUER usuário do grupo Admin. A autorização de verdade
  // continua no servidor (regra da coleção), que também passa a checar o grupo.
  /**
   * PARAR DE PUBLICAR O PADRAO A CADA ARRASTO — 20/12/2026.
   * =======================================================
   * O DONO, TAREFA CASHFLOW (b) e OPEX (b): "ao clicar em ocultar e/ou
   * reorganizar/editar colunas ... nao esta persistindo/memorizado".
   *
   * CAUSA RAIZ MEDIDA: `salvar()` chamava `cobrarPadrao()` SEMPRE, e
   * `cobrarPadrao` faz PATCH na linha de `grade_config_padrao` — o PADRAO DE
   * TODOS OS USUARIOS. Ou seja: cada arrasto do admin republicava o padrao
   * global a partir do estado daquele instante. Duas consequencias:
   *
   *   1) `personalizada` ia junto no cfg publicado. Se o gesto acontecesse
   *      com `mexeu.current` ainda falso (troca de nivel, chegada de dado),
   *      o padrao era gravado com `personalizada:false` — e na proxima
   *      abertura o efeito de padrao REAPLICAVA por cima do ajuste.
   *   2) O PATCH e assincrono e nao cancela o anterior: dois arrastos
   *      rapidos publicavam duas versoes fora de ordem, e a que chegasse
   *      por ultimo vencia — podendo ser a mais VELHA.
   *
   * AGORA o padrao so e publicado quando o dono MANDA: pelo botao explicito
   * "Publicar como padrao" (ver `publicarPadrao`). A alteracao normal fica
   * so no servidor POR USUARIO (`salvarServidor`), que e o que o pedido diz
   * — "persistindo/memorizado" para quem fez o ajuste, sem atingir os outros.
   */
}

/**
 * PUBLICAR COMO PADRÃO — 20/12/2026.
 * ==================================
 * Ação EXPLÍCITA do admin: o que está na tela dele passa a ser o padrão de
 * quem nunca personalizou aquela grade. Antes isso acontecia sozinho a cada
 * arrasto (ver o comentário em `salvar`), e por isso o ajuste "não persistia":
 * o padrão republicado voltava por cima na abertura seguinte.
 */
export async function publicarPadrao(id: string, cfg: ConfigSalva): Promise<boolean> {
  try {
    const { default: pb } = await import('@/lib/pocketbase/client')
    /* `personalizada:false` de propósito: padrão é ponto de partida */
    await cobrarPadrao(pb, id, { ...cfg, personalizada: false })
    cachePadrao.delete(id)
    return true
  } catch (_) {
    return false
  }
}

/**
 * PREFERÊNCIA NO SERVIDOR — item B, 18/12/2026.
 * ============================================
 * O DONO, três rodadas seguidas: "as colunas devem ser memorizadas por usuário
 * para que ao sair e voltar da tela ou do sistema as alterações fiquem salvas".
 *
 * O localStorage é POR NAVEGADOR. Em outro computador, outro perfil do Chrome
 * ou aba anônima, nada aparece — e é exatamente o que ele relata. Aqui a
 * preferência passa a morar no servidor, uma linha por (usuário, grade).
 *
 * Falha de rede NUNCA quebra a tela: cai de volta no localStorage.
 */
async function carregarServidor(id: string): Promise<Partial<ConfigSalva> | null> {
  try {
    const { default: pb } = await import('@/lib/pocketbase/client')
    /**
     * `isValid` NÃO SERVE AQUI — 20/12/2026.
     * ======================================
     * MEDIDO no navegador: o registro de sessão gravado pelo app tem
     * `record.id` e `token`, mas **`exp` indefinido**. Sem `exp`,
     * `authStore.isValid` é `false` mesmo com sessão ativa — e esta guarda
     * fazia `carregarServidor` sair antes da requisição. A preferência existia
     * no servidor (`ocultas:["desp_pg"]`) e a grade abria com 22 colunas.
     *
     * O teste passa a ser o que importa: existe token de sessão?
     */
    if (!pb.authStore.token) return null
    /**
     * O ID DO USUÁRIO — `model` vs `record` (20/12/2026).
     * ===================================================
     * Esta versão do PocketBase preenche `authStore.record`; `authStore.model`
     * fica VAZIO. As duas funções (ler e gravar preferência) faziam
     * `model?.id` e saíam com `undefined` — a leitura nunca acontecia, e a
     * gravação só funcionava porque o `create` levava o campo `usuario` por
     * outro caminho. MEDIDO na tela: o registro existia no servidor com
     * `ocultas:["desp_pg"]` e a grade abria com 22 colunas.
     *
     * Aceita os dois nomes, nessa ordem: o que existir.
     */
    const uid = (pb.authStore as any).record?.id || (pb.authStore as any).model?.id
    if (!uid) return null
    /**
     * URL CORRETA — 20/12/2026, a causa raiz do "não persiste".
     * =========================================================
     * O DONO reabriu o item duas vezes: "não está persistindo/memorizado por
     * usuário do app PGE".
     *
     * MEDIDO no host real do app (`shrd03-1.internal`), com a MESMA sessão:
     *   /backend/api/collections/preferencias_grade/records  → HTTP 404
     *   /api/collections/preferencias_grade/records          → HTTP 200
     *
     * `pb.send()` prefixa `/backend` no caminho, então TODA leitura e escrita
     * de preferência caía em 404 — e o `catch (_) {}` engolia o erro. A tela
     * dizia "salvou", gravava no localStorage e nunca chegava ao servidor.
     * Em outro computador, nada aparecia: exatamente o que o dono relata.
     *
     * `pb.collection()` monta `/api/collections/<nome>/records` sozinho, sem o
     * prefixo. É o caminho que acerta.
     */
    const reg = await pb
      .collection('preferencias_grade')
      .getFirstListItem(`usuario = "${uid}" && grade_id = "${id}"`)
    if (!reg || !reg.config) return null
    return JSON.parse(String(reg.config))
  } catch (_) {
    return null
  }
}

async function salvarServidor(id: string, cfg: ConfigSalva): Promise<void> {
  try {
    const { default: pb } = await import('@/lib/pocketbase/client')
    /* mesma razão do `carregarServidor`: `exp` ausente deixa `isValid` falso */
    if (!pb.authStore.token) return
    /**
     * O ID DO USUÁRIO — `model` vs `record` (20/12/2026).
     * ===================================================
     * Esta versão do PocketBase preenche `authStore.record`; `authStore.model`
     * fica VAZIO. As duas funções (ler e gravar preferência) faziam
     * `model?.id` e saíam com `undefined` — a leitura nunca acontecia, e a
     * gravação só funcionava porque o `create` levava o campo `usuario` por
     * outro caminho. MEDIDO na tela: o registro existia no servidor com
     * `ocultas:["desp_pg"]` e a grade abria com 22 colunas.
     *
     * Aceita os dois nomes, nessa ordem: o que existir.
     */
    const uid = (pb.authStore as any).record?.id || (pb.authStore as any).model?.id
    if (!uid) return
    /**
     * GRAVAÇÃO POR COLECAO — mesma correção de URL do `carregarServidor`.
     * Antes, o PATCH/POST ia para `/backend/api/...` e recebia 404 em silêncio.
     */
    const col = pb.collection('preferencias_grade')
    const corpo = {
      usuario: uid,
      grade_id: id,
      config: JSON.stringify(cfg),
      origem: 'grid',
    }
    let existente: any = null
    try {
      existente = await col.getFirstListItem(`usuario = "${uid}" && grade_id = "${id}"`)
    } catch (_) {
      /* sem registro ainda: cria */
    }
    if (existente) await col.update(existente.id, corpo)
    else await col.create(corpo)
  } catch (_) {
    /* sem servidor: a preferência local continua valendo */
  }
}

/** grava (ou atualiza) a configuração padrão da grade no servidor */
async function cobrarPadrao(pb: any, id: string, cfg: ConfigSalva) {
  try {
    const col = pb.collection('grade_config_padrao')
    const corpo = {
      grade_id: id,
      config: JSON.stringify(cfg),
      definido_por: 'lvenanciol@gmail.com',
    }
    let existente: any = null
    try {
      existente = await col.getFirstListItem(`grade_id="${id}"`)
    } catch (_) {
      /* primeiro padrão desta grade */
    }
    if (existente) await col.update(existente.id, corpo)
    else await col.create(corpo)
  } catch (_) {
    /* sem servidor: a personalização local continua valendo */
  }
}

/**
 * CONFIGURAÇÃO PADRÃO DO ADMIN — 30/11/2026
 *
 * "quando não houver personalização a configuração padrão/default da tela é do
 *  usuário admin lvenanciol@gmail.com"
 *
 * Se este navegador não tem `grid:<id>`, busca no servidor a config que o
 * admin gravou e aplica. Sem isso, cada usuário novo via a ordem do código.
 */
const cachePadrao = new Map<string, Partial<ConfigSalva>>()

export async function carregarPadrao(pb: any, id: string): Promise<Partial<ConfigSalva>> {
  if (cachePadrao.has(id)) return cachePadrao.get(id) || {}
  try {
    /* mesma correção de URL: `pb.collection` acerta `/api`, `pb.send` ia a 404 */
    let item: any = null
    try {
      item = await pb.collection('grade_config_padrao').getFirstListItem(`grade_id="${id}"`)
    } catch (_) {
      item = null
    }
    const cfg = item?.config
      ? typeof item.config === 'string'
        ? JSON.parse(item.config)
        : item.config
      : {}
    cachePadrao.set(id, cfg)
    return cfg
  } catch (_) {
    cachePadrao.set(id, {})
    return {}
  }
}

export function GridConfiguravel<T>({
  id,
  colunas,
  linhas,
  chaveLinha,
  corLinha,
  rodape,
  rodapePorColuna,
  barraTopo,
  alturaMax,
  vazio = 'Nenhum registro.',
  onDoubleClickLinha,
  onRowClick,
  generico,
  menuColunas,
  onFecharColunas,
  exportar,
  tituloExport,
  cabecalhoExport,
}: {
  /**
   * Só para FIXAR o tipo genérico sem usar `<Componente<Tipo>` na tag.
   * O plugin `vite-plugin-react-uid` injeta `data-uid` logo após o nome do
   * componente e quebra a sintaxe do argumento de tipo explícito:
   *   `<GridConfiguravel<LojaDes>` → `<GridConfiguravel data-uid="…"<LojaDes>`
   * Passar `generico={null as unknown as Tipo}` dá o mesmo tipo ao T sem
   * tocar na tag. Não é usado em runtime.
   */
  generico?: T | null
  id: string
  colunas: ColunaGrid<T>[]
  linhas: T[]
  chaveLinha: (row: T, i: number) => string
  /**
   * DESTAQUE DE LINHA — 21/12/2026 (TAREFA CASHFLOW a).
   * Devolver uma cor pinta a linha inteira; `undefined` deixa como está.
   */
  corLinha?: (row: T) => string | undefined
  /**
   * PAINEL DE COLUNAS CONTROLADO DE FORA — 02/12/2026
   * ================================================
   * O dono: "o botão colunas para personalizar colunas da grade parou de
   * funcionar".
   *
   * CAUSA: na rodada anterior eu movi o botão "Colunas" para a toolbar da
   * tela (item 1a) e REMOVI o botão de dentro da grade. Mas o painel do
   * painel continuava preso ao estado INTERNO `menuAberto`, que só o botão
   * removido alterava. O botão novo da toolbar mudava `colunasAberto` no
   * componente pai — variável que não abria nada.
   *
   * Resultado: o painel existia, renderizava, e nunca aparecia.
   *
   * CORREÇÃO: a grade aceita controle externo. O pai manda `menuColunas` e
   * `onFecharColunas`; sem eles, o comportamento antigo continua valendo.
   */
  menuColunas?: boolean
  /**
   * EXPORTAR — itens a / a1 (09/12/2026)
   * ====================================
   * O DONO: "dropdown menu no topo direito acima da grade com opções para
   * exportar a grade/tela filtrada com dados do cabeçalho filtrado nos
   * formatos .xlsx, .csv, .pdf e .docx".
   *
   * Ligado (`exportar`), a grade mostra o botão acima dela e exporta o que
   * está NA TELA — já ordenado, filtrado e agrupado. Desligado por padrão
   * para não aparecer em grade que não pediu.
   */
  exportar?: boolean
  /** nome do arquivo e título do cabeçalho; default: id da grade */
  tituloExport?: string
  /** linhas do cabeçalho filtrado (empresa, período, filtros aplicados) */
  cabecalhoExport?: Array<{ rotulo: string; valor: string }>
  onFecharColunas?: () => void
  /** conteúdo do <tfoot> — normalmente a linha de total (formato antigo) */
  rodape?: ReactNode
  /**
   * RODAPÉ POR COLUNA — formato que sobrevive a ocultar/arrastar (29/11/2026).
   *
   * Passe `{ chaveDaColuna: conteúdoDoTotal }`. O componente monta a linha na
   * MESMA ordem de `colunasVisiveis`, então ocultar uma coluna não desalinha
   * mais o total. Foi o defeito do item 11: o total de "% Var" aparecendo sob
   * "R$ M.A".
   */
  rodapePorColuna?: Record<string, ReactNode>
  /**
   * FAIXA NO CABEÇALHO DA GRADE — item (c), 16/12/2026
   * =================================================
   * O DONO: "Na grade exibida no cabeçalho das telas de inventário converter
   * em links que devem funcionar como filtro ao clique os resumos exibidos
   * acima da grade: ajustes a menos…, ajustes a mais…, líquido… etc."
   *
   * E, junto: "Remova os cards/links dos resumos nas telas de inventário dos
   * níveis 1, 2 e 3 que estão imediatamente acima da grade".
   *
   * Ou seja: o resumo não some — ele MUDA DE LUGAR. Sai de uma linha solta
   * acima da grade e passa a viver no cabeçalho dela, onde lê-se junto com as
   * colunas que ele filtra.
   *
   * O conteúdo é livre (ReactNode): quem usa monta os links.
   */
  barraTopo?: ReactNode
  alturaMax?: number
  vazio?: string
  /** duplo clique na linha (usado para descer de nível na árvore de grupos) */
  onDoubleClickLinha?: (row: T, i: number) => void
  /**
   * CLIQUE SIMPLES EM QUALQUER LINHA AVANÇA — item 0e (01/12/2026)
   * ==============================================================
   * O dono: "clique simples em qualquer linha avança para o próximo nível".
   *
   * Antes só existia `onDoubleClickLinha`. Uma grade que exige dois cliques
   * para descer de nível é o oposto do que ele pediu — e o duplo clique era
   * invisível para quem não sabia.
   *
   * REGRA: se `onRowClick` não for informado, ele HERDA `onDoubleClickLinha`.
   * Assim todo card que já descia com duplo clique passa a descer com um
   * clique, sem precisar alterar cada tela. O duplo clique continua
   * funcionando (dispara o mesmo handler).
   *
   * Isso não afeta grades SEM navegação (Despesas nível 4, produtos do
   * subgrupo): lá nenhum dos dois é passado, então a linha segue inerte.
   */
  onRowClick?: (row: T, i: number) => void
}) {
  const [ordem, setOrdem] = useState<string[]>(() => {
    const c = carregar(id)
    const existentes = colunas.map((x) => x.key)
    const salva = (c.ordem || []).filter((k) => existentes.indexOf(k) >= 0)
    // colunas novas (criadas depois da configuração salva) entram no fim
    const faltando = existentes.filter((k) => salva.indexOf(k) < 0)
    return salva.concat(faltando)
  })
  const [larguras, setLarguras] = useState<Record<string, number>>(() => {
    const base: Record<string, number> = {}
    for (const c of colunas) base[c.key] = c.largura
    return Object.assign(base, carregar(id).larguras || {})
  })
  /**
   * COLUNA FIXA NUNCA PODE FICAR OCULTA — 02/12/2026 (itens 3 e 4)
   * =============================================================
   * O DONO: no drill down → drill up, a coluna "grupo" (nível 1) e
   * "subgrupo" (nível 2) desaparecem.
   *
   * CAUSA: `key: 'grupo'` é a MESMA chave nos dois níveis, e é `fixa: true`.
   * A configuração salva guarda chaves, não o nível. Se em algum momento a
   * chave `grupo` entrou em `ocultas` (renomear/ocultar em outro nível, ou o
   * padrão do admin gravado com ela oculta), ela era aplicada mesmo sendo
   * FIXA — e a coluna sumia tanto no nivel 1 quanto no 2, inclusive ao voltar.
   *
   * CORREÇÃO: `ocultas` é filtrada contra as colunas `fixa` na CARGA e também
   * na hora de salvar. Coluna obrigatória não entra na lista, e se já estiver
   * gravada é descartada. Isso vale para qualquer tela, não só esta.
   */
  /**
   * MEDIÇÃO DO RODAPÉ FIXO — item 6
   * O rodapé usa `position: fixed`; para se alinhar à grade ele precisa da
   * largura e da posição horizontal reais do componente.
   */
  const refGrade = useRef<HTMLDivElement | null>(null)
  /** ref do div que rola a GRADE (o do overflow:auto), para ler o scrollLeft */
  const refScroll = useRef<HTMLDivElement | null>(null)
  const [larguraRodape, setLarguraRodape] = useState<number>(0)
  /** largura REAL renderizada de cada coluna (lida dos <th> do corpo) */
  const [largurasReais, setLargurasReais] = useState<Record<string, number>>({})
  const [posicaoRodape, setPosicaoRodape] = useState<number>(0)
  /**
   * SCROLL HORIZONTAL DO RODAPÉ — 21/12/2026 (TAREFA CASHFLOW c).
   * ============================================================
   * O DONO: "ao rolar a barra horizontal da grade o rodapé não move junto e
   * os totais estão ficando desalinhados das colunas".
   *
   * CAUSA: o rodapé é um `<div position:fixed>` com uma `<table>` PRÓPRIA,
   * fora do container da grade. Ele nunca soube do `scrollLeft` do corpo —
   * então as colunas andavam e o rodapé ficava parado, desalinhando os
   * totais a partir da primeira rolagem.
   *
   * CORREÇÃO: guardar o `scrollLeft` do container que rola e aplicar em
   * `transform: translateX(-scrollLeft)` nas células do rodapé, que se move
   * junto com as colunas. `transform` (e não `margin`) porque não força
   * reflow a cada pixel de rolagem.
   */
  const [scrollX, setScrollX] = useState<number>(0)

  useEffect(() => {
    const medir = () => {
      /**
       * O RODAPE MEDE O CONTAINER QUE ROLA — item c do dono, 24/12/2026.
       * ==============================================================
       * O DONO: "O rodape totalizador do N1 esta desalinhado das colunas".
       *
       * CAUSA MEDIDA: o corpo da grade rola com `overflow: auto`. Quando a
       * lista passa da altura maxima, aparece a BARRA DE ROLAGEM VERTICAL,
       * que ocupa ~15 px DENTRO do container. O `<table w-full>` do corpo
       * encolhe para `clientWidth` (largura menos a barra), mas o rodape e'
       * um `<div fixed>` fora do container e media `refGrade` — a largura
       * EXTERNA, SEM descontar a barra. Resultado: o rodape ficava ~15 px
       * mais largo e o erro se acumulava coluna a coluna.
       *
       * CORRECAO: medir `refScroll` (o div que rola) e usar
       * `clientWidth`/`getBoundingClientRect` DELE. `clientWidth` ja'
       * desconta a barra vertical, entao o rodape passa a ter exatamente a
       * mesma largura util do corpo, com ou sem barra.
       */
      const alvoMed = refScroll.current || refGrade.current
      if (!alvoMed) return
      const r = alvoMed.getBoundingClientRect()
      /* clientWidth desconta a barra de rolagem vertical; rect.width nao */
      const util = alvoMed.clientWidth || r.width
      setLarguraRodape(Math.round(util))
      setPosicaoRodape(Math.round(r.left))
      /**
       * LARGURA REAL DE CADA COLUNA, LIDA DA TABELA DO CORPO.
       * =====================================================
       * O DONO: "O rodape totalizador do N1 continua desalinhado".
       *
       * CAUSA COMPLEMENTAR: o rodape monta a propria `<colgroup>` a partir de
       * `larguras[c.key] || c.largura`. O corpo usa a MESMA expressao, mas com
       * `tableLayout: fixed` o navegador DISTRIBUI a diferenca entre a soma
       * pedida e a largura real: se a soma das colunas for menor que a tabela,
       * ele alarga proporcionalmente; se maior, ele comprime. As duas tabelas
       * fazem essa conta com larguras de tabela diferentes (uma com barra de
       * rolagem, outra sem) e o resultado por coluna nao bate.
       *
       * CORRECAO: medir a largura RENDERIZADA de cada `<th>` do corpo e passar
       * como largura fixa do `<col>` do rodape. Assim o rodape nao recalcula
       * nada — copia o que o navegador de fato desenhou.
       */
      try {
        const corpo = refScroll.current
        if (corpo) {
          const ths = corpo.querySelectorAll('thead th')
          const novas: Record<string, number> = {}
          ths.forEach((th) => {
            const k = th.getAttribute('data-col')
            if (!k) return
            const w = Math.round(th.getBoundingClientRect().width)
            if (w > 0) novas[k] = w
          })
          if (Object.keys(novas).length)
            setLargurasReais((prev) => {
              const igual =
                Object.keys(novas).length === Object.keys(prev).length &&
                Object.keys(novas).every((k) => prev[k] === novas[k])
              return igual ? prev : novas
            })
        }
      } catch (eMed) {
        /* medicao e' melhoria: se falhar, o rodape cai no `larguras` salvo */
        console.log('[grid] medicao das colunas falhou: ' + String(eMed))
      }
    }
    medir()
    const obs = new ResizeObserver(medir)
    if (refGrade.current) obs.observe(refGrade.current)
    /** a barra vertical aparece/some quando o corpo cresce: observa o corpo */
    if (refScroll.current) obs.observe(refScroll.current)
    window.addEventListener('resize', medir)
    window.addEventListener('scroll', medir, { passive: true })
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', medir)
      window.removeEventListener('scroll', medir)
    }
  }, [])

  const limparFixas = (lista: string[]) => {
    const fixas = colunas.filter((c) => c.fixa).map((c) => c.key)
    return (lista || []).filter((k) => fixas.indexOf(k) < 0)
  }

  const [ocultas, setOcultas] = useState<string[]>(() => limparFixas(carregar(id).ocultas || []))
  const [rotulos, setRotulos] = useState<
    Record<string, string | { texto: string; origem: string }>
  >(() => (carregar(id).rotulos as any) || {})
  const [ordemAtiva, setOrdemAtiva] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(
    () => carregar(id).ordemAtiva || null,
  )

  /**
   * MENU DE COLUNA — FILTRO, AGRUPAMENTO E FIXAR (item a0, 09/12/2026)
   * =================================================================
   * O DONO pediu, no cabeçalho de cada coluna, o menu do Sankhya:
   * classificar · filtrar · agrupar · fixar no início.
   *
   * `menuColuna` guarda QUAL coluna tem o menu aberto (só um por vez).
   * `filtrosCol` guarda o valor selecionado por coluna.
   * `colunasFixas` guarda as chaves fixadas, na ordem em que foram fixadas.
   * `agruparPor` guarda a chave da coluna de agrupamento (uma só: agrupar por
   * duas dimensões numa grade de análise só complica a leitura).
   */
  const [menuExport, setMenuExport] = useState(false)
  const [menuColuna, setMenuColuna] = useState<string | null>(null)
  /**
   * FECHA O MENU AO CLICAR FORA — TASK CFAT b, 13/12/2026
   * ==================================================
   * O DONO: "ao clicar em qualquer área fora do menu no cabeçalho das colunas
   * deve fechar o menu".
   *
   * DEFEITO MEDIDO: não existia NENHUM listener de clique fora. O menu só
   * fechava tocando no mesmo `⌄` ou num item dele. Um `document.addEventListener`
   * de `resize`/`scroll` e outro de `mousemove`/`mouseup` para o arraste de
   * coluna — nada para o menu.
   *
   * POR QUE `mousedown` E NÃO `click`
   * ---------------------------------
   * `click` só dispara quando o botão sobe no mesmo elemento. Se a pessoa
   * pressiona dentro do menu e solta fora (arrastando o mouse sem querer), o
   * `click` não vem e o menu fica aberto. `mousedown` fecha na intenção.
   *
   * POR QUE `capture: true`
   * ----------------------
   * Em captura, o evento passa pelo `document` ANTES de chegar ao elemento
   * clicado. Assim fecho o menu mesmo quando o alvo é um botão que chama
   * `stopPropagation` (o próprio `⌄` da coluna, que já faz isso). Sem captura,
   * clicar noutro `⌄` deixaria o menu anterior aberto por baixo.
   *
   * `Esc` também fecha — é o padrão de qualquer menu.
   */
  useEffect(() => {
    if (!menuColuna) return
    const foraDoMenu = (ev: MouseEvent) => {
      const alvo = ev.target as HTMLElement | null
      if (!alvo) return
      /* clique dentro do menu (ou no gatilho) é tratado pelo próprio menu */
      if (alvo.closest && alvo.closest('[data-menu-coluna]')) return
      if (alvo.closest && alvo.closest('[data-gatilho-coluna]')) return
      setMenuColuna(null)
    }
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuColuna(null)
    }
    document.addEventListener('mousedown', foraDoMenu, true)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', foraDoMenu, true)
      document.removeEventListener('keydown', tecla)
    }
  }, [menuColuna])
  /**
   * POSIÇÃO DO MENU DE COLUNA — item a (09/12/2026)
   * ==============================================
   * Com `position: fixed`, o menu precisa da coordenada do clique na tela.
   * Sem isso ele abriria sempre no canto superior esquerdo.
   */
  const [posMenu, setPosMenu] = useState<{ x: number; y: number } | null>(null)
  const [filtrosCol, setFiltrosCol] = useState<Record<string, string>>({})
  /**
   * CHECKBOX POR VALOR — item a, 13/12/2026
   * ======================================
   * O DONO: "o filtro de valores existente no menu de colunas não deve exibir
   * faixa de valores e sim exibir checkbox com os valores existentes na coluna
   * para seleção/filtro".
   *
   * SUBSTITUI a faixa mín/máx que eu havia posto em CFAT b. A faixa servia
   * para coluna de dinheiro com centenas de valores, mas o dono quer escolher
   * os valores que existem — e é o que o Sankhya faz.
   *
   * GUARDA DE VOLUME: uma coluna como "R$ Mês" tem 609 valores distintos em
   * 609 linhas; renderizar isso num menu não é filtro, é a tabela. Então:
   *  · até LIMITE_CHECK valores → checkbox de TODOS eles, como pedido;
   *  · acima → agrupa por faixa de grandeza (0 · at\u00e9 10 · at\u00e9 100 ·
   *    at\u00e9 1 mil · acima), cada grupo com checkbox.
   * Racional: o dono precisa achar o que destoa, não ler 600 linhas.
   */
  const LIMITE_CHECK = 60
  const [checksCol, setChecksCol] = useState<Record<string, string[]>>({})

  /** valores distintos de uma coluna, em texto de exibição */
  const valoresDistintos = (key: string): string[] => {
    const col = colunas.filter((c) => c.key === key)[0]
    if (!col) return []
    const set: Record<string, true> = {}
    const out: string[] = []
    for (const row of linhas) {
      let t = ''
      if (col.valorTexto) {
        try {
          t = String(col.valorTexto(row) || '')
        } catch (_e) {
          t = ''
        }
      } else if (col.valorOrdenacao) {
        /* coluna numérica: usa o valor que ordena, formatado curto */
        try {
          const v = col.valorOrdenacao(row)
          t = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v || '')
        } catch (_e) {
          t = ''
        }
      }
      if (t === '') continue
      if (!set[t]) {
        set[t] = true
        out.push(t)
      }
    }
    return out
  }

  /** via de regra: o que o checkbox representa (o valor cru ou o grupo de faixa) */
  const chaveDoValor = (col: any, raw: string): string => {
    if (!col.valorOrdenacao || col.valorTexto) return raw
    const n = Number(raw)
    if (isNaN(n)) return raw
    const abs = Math.abs(n)
    if (abs === 0) return 'zero'
    if (abs <= 10) return 'a10'
    if (abs <= 100) return 'a100'
    if (abs <= 1000) return 'a1000'
    return 'maior'
  }

  const rotuloDaChave = (k: string): string => {
    if (k === 'zero') return 'R$ 0,00'
    if (k === 'a10') return 'de 0,01 a 10'
    if (k === 'a100') return 'de 10 a 100'
    if (k === 'a1000') return 'de 100 a 1 mil'
    if (k === 'maior') return 'acima de 1 mil'
    return k
  }

  /** opções que o menu mostra: todos os valores, ou os grupos quando há demais */
  const opcoesDe = (key: string): { valor: string; rotulo: string }[] => {
    const col = colunas.filter((c) => c.key === key)[0]
    const brutos = valoresDistintos(key)
    const agrupar = !!col && !col.valorTexto && !!col.valorOrdenacao && brutos.length > LIMITE_CHECK
    if (!agrupar) return brutos.map((v) => ({ valor: v, rotulo: v }))
    const vistos: Record<string, true> = {}
    const out: { valor: string; rotulo: string }[] = []
    for (const b of brutos) {
      const k = chaveDoValor(col, b)
      if (vistos[k]) continue
      vistos[k] = true
      out.push({ valor: k, rotulo: rotuloDaChave(k) })
    }
    return out
  }

  const alternarCheck = (key: string, valor: string) => {
    setChecksCol((l) => {
      const atual = l[key] || []
      const novo =
        atual.indexOf(valor) >= 0 ? atual.filter((x) => x !== valor) : atual.concat([valor])
      const copia = { ...l }
      if (novo.length) copia[key] = novo
      else delete copia[key]
      return copia
    })
  }
  const [colunasFixas, setColunasFixas] = useState<string[]>([])
  const [agruparPor, setAgruparPor] = useState<string | null>(null)

  const [menuAberto, setMenuAberto] = useState(false)
  const [arrastando, setArrastando] = useState<string | null>(null)
  /**
   * O GESTO FOI ARRASTO — 18/12/2026.
   * O navegador dispara `click` no fim de um drag. Sem esta marca, soltar uma
   * coluna também a ordenava (o `onClick` do `<th>` chamava `clicarTitulo`),
   * e a ordem mudava por baixo do arrasto — exatamente o "não salva" que o
   * dono relatou em todas as rodadas.
   */
  const arrastouRef = useRef(false)
  const [sobreAlvo, setSobreAlvo] = useState<string | null>(null)
  const [editandoRotulo, setEditandoRotulo] = useState<string | null>(null)
  const [textoRotulo, setTextoRotulo] = useState('')
  /**
   * BUSCA EM TODOS OS CAMPOS — pedido do dono, 01/12/2026
   * ====================================================
   * "Inserir barra de pesquisa no topo das telas em todos os níveis onde, ao
   *  digitar, deve buscar imediatamente o conteúdo digitado em qualquer campo
   *  da tela."
   *
   * Implementada AQUI no GridConfiguravel para valer em toda grade do sistema
   * de uma vez — a alternativa (um campo por tela) repetiria o mesmo código
   * em 8+ componentes e esqueceria alguns.
   *
   * A comparação é feita sobre o VALOR RENDERIZADO de cada célula, não sobre a
   * chave: assim o usuário acha "R$ 12.345,67", "2,01%" ou "05/11/2026" mesmo
   * que a célula seja formatada.
   *
   * `semAcento` + minúsculas: "acougue" acha "AÇOUGUE".
   */
  const [busca, setBusca] = useState('')

  const redimensionando = useRef<{ key: string; inicioX: number; larguraInicial: number } | null>(
    null,
  )

  /**
   * TRAVA PERSISTIDA — 18/12/2026 (TAREFA INVENTÁRIO).
   * `mexeu` é um `useRef` e morre quando a grade REMONTA (drill-down
   * N2 -> N3 -> N2). Este ref diz se a configuração GRAVADA já é uma escolha
   * explícita do usuário, e sobrevive ao remonte porque vem do localStorage
   * (e do servidor, na resposta de `carregarServidor`).
   *
   * DECLARADO AQUI, ANTES DO EFEITO DO PADRÃO DO ADMIN — 18/12/2026.
   * Ele é usado lá dentro (guarda `jaPersonalizada`) e estava declarado
   * 100 linhas ABAIXO. `const` não sofre hoisting utilizável: seria
   * `ReferenceError: Cannot access 'personalizadaRef' before initialization`
   * em runtime, derrubando a tela do Desempenho. O build não pega isso.
   */
  const personalizadaRef = useRef<boolean>(!!carregar(id).personalizada)

  /**
   * PADRÃO DO ADMIN — só se este navegador NÃO tem personalização (29/11/2026)
   *
   * Roda uma vez. Se `grid:<id>` existe no localStorage, respeita a escolha do
   * usuário e não faz nada. Se não existe, busca a config que o admin gravou e
   * aplica — é o pedido "quando não houver personalização, o default é do
   * admin".
   */
  useEffect(() => {
    let vivo = true
    try {
      const local = localStorage.getItem(PREFIXO + chaveDoUsuario(id))
      if (local) return
    } catch (_) {
      return
    }
    /**
     * TRAVA DE INTERAÇÃO — 17/12/2026 (item 3 do dono)
     * ===============================================
     * O DONO: "movi a coluna EST. ANTES para antes de Local, fechei e reabri,
     * e ela não persistiu no novo local".
     *
     * CAUSA: este efeito aplica o PADRÃO do servidor, e a busca é
     * assíncrona. Se a pessoa arrastar uma coluna ANTES da resposta chegar,
     * o `setOrdem(padrao.ordem)` desfaz o arrasto — e o efeito que salva
     * grava a ordem do padrão por cima.
     *
     * AGORA: a chegada do padrão não pode mais desfazer uma escolha feita
     * enquanto ele vinha. `mexeu.current` é ligado no primeiro gesto de
     * coluna (arrastar, largura, ocultar, renomear) e o padrão desiste.
     */
    ;(async () => {
      try {
        const { default: pb } = await import('@/lib/pocketbase/client')
        const padrao = await carregarPadrao(pb, id)
        if (!vivo || !padrao || !Object.keys(padrao).length) return
        /**
         * O PADRÃO DO ADMIN NÃO MANDA EM QUEM JÁ PERSONALIZOU — 18/12/2026.
         * =================================================================
         * TAREFA GRADE (b) do dono: "altero uma coluna e o app diz que salvou
         * mas mantém os nomes padrão".
         *
         * MEDIDO: o padrão do Admin (`grade_config_padrao` de
         * `casafruti-lojas`) contém `rotulos: {"faturamento":"R$ Mes"}` — a
         * versão ANTIGA do rótulo. A guarda acima só consulta o
         * `localStorage`; quando ele está vazio (outro navegador, cache
         * limpo, primeira visita), o padrão chega e `setRotulos(padrao.rotulos)`
         * repõe o nome antigo por cima do que a pessoa acabou de salvar.
         *
         * Agora, se a config gravada já marca `personalizada`, o padrão não
         * toca em ordem, largura, ocultas nem rótulos.
         */
        const jaPersonalizada = personalizadaRef.current === true || mexeu.current === true
        if (jaPersonalizada) return
        /**
         * COLUNA FORA DO PADRÃO FICA NA POSIÇÃO DO CÓDIGO — 17/12/2026
         * ==========================================================
         * ANTES: `salva.concat(faltando)` jogava toda coluna ausente do
         * padrão para o FIM. O `est_antes` é a 4ª do código e não estava no
         * padrão gravado em 14/12 — então ele ia para o fim da grade.
         *
         * AGORA: percorro a ordem do CÓDIGO e, para cada coluna, decido:
         * se ela está no padrão, uso a posição do padrão; se não está, ela
         * mantém a posição relativa que tem no código.
         */
        const existentes = colunas.map((x) => x.key)
        if (padrao.ordem) {
          const noPadrao = padrao.ordem.filter((k) => existentes.indexOf(k) >= 0)
          const fora = existentes.filter((k) => noPadrao.indexOf(k) < 0)
          /* reconstroi: anda a ordem do padrão e insere as ausentes na
             posição que elas ocupam no código */
          const resultado = []
          let cursor = 0
          for (let i = 0; i < existentes.length; i++) {
            const chave = existentes[i]
            if (fora.indexOf(chave) >= 0) {
              resultado.push(chave)
            } else {
              while (cursor < noPadrao.length && noPadrao[cursor] !== chave) {
                const cand = noPadrao[cursor]
                if (fora.indexOf(cand) < 0 && resultado.indexOf(cand) < 0) resultado.push(cand)
                cursor++
              }
              if (resultado.indexOf(chave) < 0) resultado.push(chave)
              cursor++
            }
          }
          for (const k of noPadrao) if (resultado.indexOf(k) < 0) resultado.push(k)
          if (!mexeu.current && !personalizadaRef.current) setOrdem(resultado)
        }
        /**
         * O PADRAO NAO PODE DESFAZER O QUE O USUARIO JA AJUSTOU — 18/12/2026
         * =================================================================
         * O DONO: "as colunas dos niveis nao estao persistindo as alteracoes
         * nas colunas, ou seja, o app deve memorizar os ajustes de colunas por
         * usuario logado ao sair e voltar da tela ou do sistema".
         *
         * CAUSA MEDIDA: so a ORDEM estava protegida por `mexeu.current`.
         * LARGURA, COLUNAS OCULTAS e ROTULOS eram sobrescritos pelo padrao do
         * servidor, que chega de forma ASSINCRONA — depois do gesto.
         * Efeito: o usuario redimensiona ou renomeia, a tela mostra o novo, e
         * na proxima abertura o padrao apaga. Nada parecia persistir.
         *
         * AGORA os tres respeitam a mesma trava da ordem: se o usuario mexeu
         * nesta sessao, o padrao nao toca no que ele escolheu.
         */
        if (!mexeu.current && !personalizadaRef.current) {
          if (padrao.larguras) {
            const base: Record<string, number> = {}
            for (const c of colunas) base[c.key] = c.largura
            setLarguras(Object.assign(base, padrao.larguras))
          }
          if (padrao.ocultas) setOcultas(limparFixas(padrao.ocultas))
          if (padrao.rotulos) setRotulos(padrao.rotulos)
        }
      } catch (_) {
        /* sem servidor: fica o default do código */
      }
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  /**
   * TROCA DE ID — RELÊ A CONFIGURAÇÃO DO NÍVEL (13/12/2026)
   * ======================================================
   * O DONO: "ao reorganizar, redimensionar, ao alterar qualquer coluna
   * persistir por usuário; volta ao estado anterior ao fechar a tela ou
   * mudar o nível e retornar".
   *
   * CAUSA: os `useState` acima só leem o localStorage na PRIMEIRA montagem.
   * Quando o drill-down troca o `id` (casafruti-grupos-...-p → ...-f10500),
   * o React reaproveita a MESMA instância, nenhum inicializador roda de novo
   * e a grade segue com a configuração do nível anterior. Ao voltar, o que
   * aparece é o estado que sobrou — a ordem e a largura "voltam".
   *
   * Este efeito relê tudo quando o `id` muda, mas NUNCA na montagem (o
   * useState já leu) — senão apagaria uma alteração recém-feita.
   *
   * `pularSalvar` existe porque o efeito que grava roda no MESMO commit, com
   * o estado velho: sem a trava ele gravaria a configuração do nível anterior
   * dentro da chave do nível novo e contaminaria a grade recém-aberta.
   */
  const idAnterior = useRef<string | null>(null)
  const pularSalvar = useRef(false)
  /**
   * `mexeu` — a pessoa já ajustou coluna nesta grade? (17/12/2026)
   * O padrão do servidor chega por rede e NÃO pode desfazer um arrasto que
   * aconteceu enquanto ele vinha. Ligado no primeiro gesto de coluna.
   */
  const mexeu = useRef(false)
  // sobe o nível da trava: quem arrastar nesta sessão passa a ser "personalizada"
  useEffect(() => {
    if (mexeu.current) personalizadaRef.current = true
  }, [ordem, larguras, ocultas, rotulos])
  useEffect(() => {
    /**
     * NA MONTAGEM TAMBÉM SE LÊ O SERVIDOR — 20/12/2026.
     * =================================================
     * O DONO reabriu o item: "não está persistindo/memorizado por usuário do
     * app PGE". MEDIDO com o `fetch` instrumentado: **zero** chamadas a
     * `preferencias_grade` ao abrir o card.
     *
     * CAUSA: quem evita "apagar uma alteração recém-feita" aqui é
     * `pularSalvar` e a comparação de `id`, não este `return`. Ele existia
     * para não reler o localStorage na montagem — mas `carregarServidor`
     * mora DENTRO deste efeito, então a preferência do servidor nunca era
     * consultada na primeira abertura. Em máquina nova, ou com o navegador
     * limpo, a configuração do usuário nunca chegava.
     *
     * AGORA: em `id` novo, o efeito segue até o fim — relê o localStorage
     * (idempotente, o `useState` já leu o mesmo) E consulta o servidor. O
     * `pularSalvar` continua impedindo que a releitura vire gravação.
     */
    const primeiraVez = idAnterior.current === null
    if (!primeiraVez && idAnterior.current === id) return
    idAnterior.current = id
    pularSalvar.current = true
    const c = carregar(id)
    /* a trava acompanha o NÍVEL: cada id tem a sua escolha gravada */
    mexeu.current = false
    personalizadaRef.current = !!(c as any).personalizada
    const existentes = colunas.map((x) => x.key)
    const salva = (c.ordem || []).filter((k) => existentes.indexOf(k) >= 0)
    const faltando = existentes.filter((k) => salva.indexOf(k) < 0)
    setOrdem(salva.concat(faltando))
    const base: Record<string, number> = {}
    for (const col of colunas) base[col.key] = col.largura
    setLarguras(Object.assign(base, c.larguras || {}))
    setOcultas(limparFixas(c.ocultas || []))
    setRotulos((c.rotulos as any) || {})
    setOrdemAtiva(c.ordemAtiva || null)

    /**
     * PREFERÊNCIA DO SERVIDOR — item B, 18/12/2026.
     * Depois de aplicar o que está no navegador, pergunta ao servidor. Se houver
     * uma preferência do usuário para esta grade, ela MANDA — é o que faz a
     * configuração acompanhar o usuário entre máquinas e navegadores.
     * `mexeu.current` protege um gesto feito enquanto a resposta vinha.
     */
    ;(async () => {
      const doServidor = await carregarServidor(id)
      if (!doServidor || !Object.keys(doServidor).length) return
      if (mexeu.current) return
      /**
       * O LOCAL VENCE QUANDO É ESCOLHA EXPLÍCITA — 18/12/2026 (opção A, do dono).
       * ======================================================================
       * O DONO: "as movimentações de colunas não estão sendo salvas de forma
       * alguma"; "continua não salvando o novo nome da coluna".
       *
       * CAUSA MEDIDA: só o bloco de larguras/ocultas estava protegido. A ORDEM
       * e os ROTULOS eram sobrescritos pelo que viesse do servidor, sem
       * comparar nada — e registros gravados por builds antigos (sem a marca
       * `personalizada`) devolvem a ordem do código e `rotulos: {}`. A cada
       * montagem eles apagavam a escolha do usuário. Daí "Salvo" aparecer na
       * tela e a grade voltar ao padrão: gravou certo, a leitura desfez.
       *
       * AGORA: se o que está GRAVADO NESTE NAVEGADOR já é escolha explícita do
       * usuário, a resposta do servidor não toca em ordem, larguras, ocultas
       * nem rotulos. O servidor só é aplicado quando o local não é
       * personalizado — que é o caso de máquina nova, e é para isso que a
       * preferência no servidor existe.
       */
      if (personalizadaRef.current) return
      // se o servidor já tem uma escolha explícita deste usuário, a trava sobe
      if ((doServidor as any).personalizada) personalizadaRef.current = true
      const existentes = colunas.map((x) => x.key)
      const salva = (doServidor.ordem || []).filter((k) => existentes.indexOf(k) >= 0)
      if (salva.length) {
        const faltando = existentes.filter((k) => salva.indexOf(k) < 0)
        pularSalvar.current = true
        setOrdem(salva.concat(faltando))
      }
      if (doServidor.larguras && Object.keys(doServidor.larguras).length) {
        const base: Record<string, number> = {}
        for (const col of colunas) base[col.key] = col.largura
        pularSalvar.current = true
        setLarguras(Object.assign(base, doServidor.larguras))
      }
      if (doServidor.ocultas) {
        pularSalvar.current = true
        setOcultas(limparFixas(doServidor.ocultas))
      }
      /*
       * RÓTULOS VAZIOS NÃO SÃO ESCOLHA — 18/12/2026.
       * `{}` é verdadeiro em JavaScript: sem esta guarda, um registro antigo
       * com `rotulos: {}` apagava todos os nomes que o usuário já tinha
       * salvado. Vazio significa "sem preferência", não "use o padrão".
       */
      if (doServidor.rotulos && Object.keys(doServidor.rotulos).length) {
        pularSalvar.current = true
        setRotulos(doServidor.rotulos as any)
      }
      if (doServidor.ordemAtiva) {
        pularSalvar.current = true
        setOrdemAtiva(doServidor.ordemAtiva)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  /**
   * O EDITOR AVISOU QUE GRAVOU — 18/12/2026 (item 4, print do dono)
   * ==============================================================
   * O DONO: "Coluna 'Faturamento' alterada para 'R$ Mês' e ao salvar, não
   * persiste a coluna alterada".
   *
   * O dado SEMPRE foi gravado certo: a chave `grid:<email>@<id>` recebia
   * `rotulos = {"faturamento":{"texto":"R$ Mês",...}}`. Mas esta grade lê a
   * configuração UMA vez, no mount — e o diálogo "Editar colunas" grava
   * direto no localStorage sem remontar a tela. Resultado: recarregando a
   * página o nome novo aparecia, e sem recarregar não. Era só isso.
   *
   * Aqui a grade passa a escutar o aviso do editor e relê a PRÓPRIA config.
   * Nada é recalculado nem sobrescrito: só reflete o que já foi gravado.
   * `pularSalvar` evita que essa releitura vire uma gravação de volta.
   */
  useEffect(() => {
    const aoGravar = (ev: Event) => {
      const det = (ev as CustomEvent).detail || {}
      if (det.id && det.id !== id) return
      pularSalvar.current = true
      const c = carregar(id)
      const existentes = colunas.map((x) => x.key)
      const salva = (c.ordem || []).filter((k) => existentes.indexOf(k) >= 0)
      const faltando = existentes.filter((k) => salva.indexOf(k) < 0)
      setOrdem(salva.concat(faltando))
      const base: Record<string, number> = {}
      for (const col of colunas) base[col.key] = col.largura
      setLarguras(Object.assign(base, c.larguras || {}))
      setOcultas(limparFixas(c.ocultas || []))
      setRotulos((c.rotulos as any) || {})
      setOrdemAtiva(c.ordemAtiva || null)
    }
    window.addEventListener('pge:grid-config', aoGravar)
    return () => window.removeEventListener('pge:grid-config', aoGravar)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, colunas])

  // persiste sempre que qualquer peça muda
  useEffect(() => {
    if (pularSalvar.current) {
      pularSalvar.current = false
      return
    }
    /**
     * SÓ GRAVA CHAVES QUE EXISTEM NESTA GRADE — 02/12/2026
     * ===================================================
     * O sintoma "a coluna grupo some ao voltar do nível 3" vinha daqui
     * também: se `ocultas` trouxesse uma chave de OUTRA grade (`produto`,
     * `codprod`…), ela era gravada de qualquer forma e contaminava a
     * configuração. Agora o que sai é filtrado contra as colunas reais.
     */
    const existentes = colunas.map((c) => c.key)
    /**
     * A MARCA DE ESCOLHA EXPLÍCITA — 18/12/2026.
     * Só vira `true` quando a pessoa faz um gesto (arrastar, redimensionar,
     * ocultar, renomear, resetar). Sem isso, a simples troca de nível marcaria
     * a grade como personalizada e o padrão do Admin nunca mais se aplicaria.
     */
    const escolha = mexeu.current || personalizadaRef.current === true
    /**
     * RELÊ O RÓTULO GRAVADO ANTES DE REGRAVAR — 18/12/2026.
     * =====================================================
     * TAREFA GRADE (b): "altero uma coluna, o app diz que salvou e mantém o
     * nome padrão".
     *
     * CAUSA MEDIDA: este efeito roda a cada mudança de `ordem`, `larguras`,
     * `ocultas`, `rotulos` ou `ordemAtiva` e grava o objeto `cfg` inteiro.
     * O `rotulos` que ele grava vem do ESTADO REACT. O diálogo "Editar
     * colunas" grava DIRETO no localStorage e avisa por evento — mas se
     * qualquer outra peça mudar depois (chegada de dados, ordenação, cache),
     * este efeito roda com o `rotulos` velho e SOBRESCREVE o rótulo novo
     * pelo antigo.
     *
     * MEDIDO na tela: `localStorage` ficava com `{"texto":"DIGITADO"}` e a
     * grade continuava desenhando o título anterior.
     *
     * AGORA: antes de gravar, o rótulo é relido do storage. Quem renomeou foi
     * o editor, e o storage é a fonte da verdade dele.
     */
    let rotulosParaGravar = rotulos
    try {
      const gravado = JSON.parse(
        localStorage.getItem(PREFIXO + chaveDoUsuario(id)) || '{}',
      ) as Partial<ConfigSalva>
      if (gravado && gravado.rotulos && Object.keys(gravado.rotulos).length) {
        rotulosParaGravar = gravado.rotulos as any
      }
    } catch (_) {
      /* sem storage legível: grava o estado, como antes */
    }
    const cfg: ConfigSalva = {
      ordem: ordem.filter((k) => existentes.indexOf(k) >= 0),
      larguras,
      ocultas: limparFixas(ocultas.filter((k) => existentes.indexOf(k) >= 0)),
      rotulos: rotulosParaGravar,
      ordemAtiva,
      personalizada: escolha,
    }
    salvar(id, cfg)
    /**
     * GRAVA NO SERVIDOR SÓ QUANDO HÁ ESCOLHA DO USUÁRIO — 20/12/2026.
     * ===============================================================
     * O DONO reabriu o item: "não está persistindo/memorizado por usuário do
     * app PGE". Duas causas, as duas agora fechadas:
     *
     * 1) `pb.send('/api/...')` ia para `/backend/api/...` e voltava **404** —
     *    MEDIDO no host real do app: 404 em `/backend/api/...`, 200 em
     *    `/api/...`. Trocado por `pb.collection()`, que acerta o caminho.
     * 2) Mesmo com a URL certa, este efeito grava a CADA mudança de estado —
     *    inclusive quando o PADRÃO do admin é aplicado na montagem. Esse
     *    write de `ocultas:[] / personalizada:false` chegava DEPOIS do write
     *    do usuário e apagava a escolha dele no servidor. MEDIDO: registro
     *    com `ocultas:[]` e `personalizada:false` logo após ocultar uma
     *    coluna.
     *
     * AGORA: sem `escolha` (nenhum gesto do usuário nesta sessão nem escolha
     * gravada), a gravação no servidor não sai. O estado de "só vendo o
     * padrão" não vira preferência de ninguém.
     */
    if (escolha) void salvarServidor(id, cfg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ordem, larguras, ocultas, rotulos, ordemAtiva])

  // redimensionar: escuta no document durante o gesto
  useEffect(() => {
    const mover = (ev: MouseEvent) => {
      const r = redimensionando.current
      if (!r) return
      const delta = ev.clientX - r.inicioX
      const col = colunas.filter((c) => c.key === r.key)[0]
      const min = (col && col.min) || 60
      const novo = Math.max(min, r.larguraInicial + delta)
      mexeu.current = true
      setLarguras((prev) => Object.assign({}, prev, { [r.key]: novo }))
    }
    const soltar = () => {
      redimensionando.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.addEventListener('mousemove', mover)
    document.addEventListener('mouseup', soltar)
    return () => {
      document.removeEventListener('mousemove', mover)
      document.removeEventListener('mouseup', soltar)
    }
  }, [colunas])

  const iniciarRedimensao = (ev: React.MouseEvent, key: string) => {
    ev.preventDefault()
    ev.stopPropagation()
    redimensionando.current = {
      key: key,
      inicioX: ev.clientX,
      larguraInicial: larguras[key] || 120,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const clicarTitulo = (col: ColunaGrid<T>) => {
    if (!col.valorOrdenacao) return
    setOrdemAtiva((prev) => {
      if (!prev || prev.key !== col.key) return { key: col.key, dir: 'desc' }
      return { key: col.key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
    })
  }

  /**
   * COLUNAS VISÍVEIS, COM AS FIXADAS NO INÍCIO — item a0 (09/12/2026)
   * =================================================================
   * A ordem vem do usuário (arrasto) e as ocultas saem. Depois as colunas
   * FIXADAS são trazidas para a frente, na ordem em que foram fixadas —
   * é o "fixar no início da grade" do menu de coluna do Sankhya.
   */
  const colunasVisiveis = useMemo(() => {
    const base = ordem
      .map((k) => colunas.filter((c) => c.key === k)[0])
      .filter((c) => !!c && ocultas.indexOf(c.key) < 0)
    if (!colunasFixas.length) return base
    const fixas = colunasFixas.map((k) => base.filter((c) => c.key === k)[0]).filter((c) => !!c)
    const resto = base.filter((c) => colunasFixas.indexOf(c.key) < 0)
    return fixas.concat(resto)
  }, [ordem, colunas, ocultas, colunasFixas])

  /** texto comparável: sem acento, minúsculo, espaços normalizados */
  const norm = (s: unknown) =>
    String(s === null || s === undefined ? '' : s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()

  /**
   * FILTRO DA BUSCA — procura em TODOS os campos de cada linha.
   *
   * Varre o objeto inteiro (não só as colunas visíveis), porque o dono pediu
   * "em qualquer campo da tela". Assim, mesmo uma coluna oculta continua
   * achável — o que é o comportamento esperado de uma busca global.
   */
  const linhasFiltradas = useMemo(() => {
    const q = norm(busca)
    if (!q) return linhas
    return linhas.filter((row) => {
      try {
        const vals = Object.values(row as Record<string, unknown>)
        for (const v of vals) {
          if (v === null || v === undefined) continue
          if (typeof v === 'object') {
            if (norm(JSON.stringify(v)).indexOf(q) >= 0) return true
            continue
          }
          if (norm(v).indexOf(q) >= 0) return true
        }
      } catch (_) {
        /* linha sem formato esperado: não filtra por ela */
      }
      return false
    })
  }, [linhas, busca])

  /**
   * AÇÃO DA LINHA — item 0e (01/12/2026)
   * Prefere `onRowClick`; se a tela só passou `onDoubleClickLinha` (os cards
   * antigos), herda ele. Sem nenhum dos dois, a linha fica inerte.
   */
  const acaoLinha = onRowClick || onDoubleClickLinha || undefined

  const linhasOrdenadas = useMemo(() => {
    if (!ordemAtiva) return linhasFiltradas
    const col = colunas.filter((c) => c.key === ordemAtiva.key)[0]
    if (!col || !col.valorOrdenacao) return linhasFiltradas
    const f = col.valorOrdenacao
    const copia = linhasFiltradas.slice()
    copia.sort((a, b) => {
      const va = f(a)
      const vb = f(b)
      if (va === null || va === undefined) return 1
      if (vb === null || vb === undefined) return -1
      if (typeof va === 'number' && typeof vb === 'number') {
        return ordemAtiva.dir === 'asc' ? va - vb : vb - va
      }
      const sa = String(va)
      const sb = String(vb)
      return ordemAtiva.dir === 'asc'
        ? sa.localeCompare(sb, 'pt-BR')
        : sb.localeCompare(sa, 'pt-BR')
    })
    return copia
  }, [linhasFiltradas, ordemAtiva, colunas])

  const moverColuna = (de: string, para: string) => {
    if (de === para) return
    mexeu.current = true
    setOrdem((prev) => {
      const copia = prev.slice()
      const iDe = copia.indexOf(de)
      const iPara = copia.indexOf(para)
      if (iDe < 0 || iPara < 0) return prev
      copia.splice(iDe, 1)
      copia.splice(iPara, 0, de)
      return copia
    })
  }

  /**
   * MOVER POR SETAS — 18/12/2026 (TAREFA INVENTÁRIO).
   * Troca a coluna de posição com a vizinha e deixa o efeito de persistência
   * gravar. Diferente do arrasto, não depende de drag-and-drop: um clique é um
   * evento que o React sempre recebe.
   */
  const moverNaOrdem = (key: string, dir: -1 | 1) => {
    const i = ordem.indexOf(key)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ordem.length) return
    mexeu.current = true
    const copia = ordem.slice()
    copia[i] = ordem[j]
    copia[j] = key
    setOrdem(copia)
  }

  const resetar = () => {
    mexeu.current = true
    const base: Record<string, number> = {}
    for (const c of colunas) base[c.key] = c.largura
    setOrdem(colunas.map((c) => c.key))
    setLarguras(base)
    setOcultas([])
    setRotulos({})
    setOrdemAtiva(null)
  }

  /**
   * TÍTULO DA COLUNA — CORRIGIDO 02/12/2026 (item 3)
   * ===============================================
   * O DONO: "ao drilldown/drillup ou sair e voltar da tela que exibe vendas
   * por grupo e subgrupo o nome das colunas grupo e subgrupo estão
   * desaparecendo".
   *
   * CAUSA: o rótulo renomeado é guardado por `key` da coluna. A coluna
   * principal tem `key: 'grupo'` nos DOIS níveis, mas o título muda:
   * "Grupo de produtos" no nível 1 e "Subgrupo" no nível 2. Quando o usuário
   * renomeava (ou o componente reescrevia) o rótulo de um nível, o outro
   * herdava o mesmo valor e o título original se perdia — o cabeçalho ficava
   * vazio.
   *
   * CORREÇÃO: guardo também o TÍTULO DE ORIGEM junto com o rótulo. Se a
   * coluna em cena tem `titulo` diferente do que foi salvo, o rótulo salvo
   * pertence a OUTRO nível e é ignorado — o cabeçalho volta ao título da
   * definição, nunca fica em branco.
   */
  /**
   * FILTRO POR COLUNA — item a0 (09/12/2026)
   * =======================================
   * Cada coluna pode ter um valor escolhido no menu do cabeçalho. A linha
   * passa se TODOS os filtros ativos casarem. Sem filtro, nada muda.
   */
  const linhasComFiltroCol = useMemo(() => {
    const ativos = Object.keys(filtrosCol).filter((k) => !!filtrosCol[k])
    /**
     * FILTRO POR CHECKBOX NUNCA APLICAVA — item (d), 16/12/2026
     * ========================================================
     * O DONO: "o FILTRO de valores no menu de coluna existente no cabeçalho
     * das colunas não está sendo aplicado após seleção".
     *
     * CAUSA MEDIDA: `if (!ativos.length) return linhasOrdenadas` saía da
     * função quando não havia filtro de TEXTO (`filtrosCol`) — e o laço de
     * `checksCol`, que vem DEPOIS, nunca rodava. Resultado: marcar qualquer
     * checkbox no menu não filtrava NADA, porque o único caminho que chega
     * ao laço exige um filtro de texto ativo.
     *
     * O usuário via o menu aceitar a marca (o estado mudava, o checkbox ficava
     * azul) e a grade continuava inteira — sem erro, sem aviso.
     *
     * AGORA a saída antecipada só acontece quando NÃO há nenhum dos dois
     * filtros. Com checkbox marcado, a função filtra.
     */
    const temChecks = Object.keys(checksCol).some((k) => {
      const m = checksCol[k]
      return !!m && m.length > 0
    })
    if (!ativos.length && !temChecks) return linhasOrdenadas
    return linhasOrdenadas.filter((row) => {
      for (const k of ativos) {
        const col = colunas.filter((c) => c.key === k)[0]
        if (!col || !col.valorTexto) continue
        let txt = ''
        try {
          txt = String(col.valorTexto(row) || '')
        } catch (_e) {
          txt = ''
        }
        if (norm(txt) !== norm(filtrosCol[k])) return false
      }
      /**
       * CHECKBOX POR VALOR DA COLUNA — item a, 13/12/2026
       * =================================================
       * O DONO: "o filtro de valores no menu de colunas não deve exibir faixa
       * de valores e sim exibir checkbox com os valores existentes na coluna
       * para seleção/filtro".
       *
       * Substitui a faixa mín/máx (CFAT b). Guarda: coluna numérica com mais
       * de LIMITE_CHECK valores distintos é agrupada por grandeza — 609
       * checkboxes não são filtro, são a tabela.
       *
       * Sem nenhum marcado na coluna = sem filtro nesta coluna.
       */
      for (const kc of Object.keys(checksCol)) {
        const marcas = checksCol[kc]
        if (!marcas || !marcas.length) continue
        const colC = colunas.filter((c) => c.key === kc)[0]
        if (!colC) continue
        /* valor cru da linha, do mesmo jeito que o menu listou */
        let cru = ''
        if (colC.valorTexto) {
          try {
            cru = String(colC.valorTexto(row) || '')
          } catch (_e) {
            cru = ''
          }
        } else if (colC.valorOrdenacao) {
          try {
            const v = colC.valorOrdenacao(row)
            cru = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v || '')
          } catch (_e) {
            cru = ''
          }
        }
        if (cru === '') return false
        /* a marca é o valor cru, ou o grupo de grandeza quando houve agrupamento */
        const chave = marcas.indexOf(cru) >= 0 ? cru : chaveDoValor(colC, cru)
        if (marcas.indexOf(chave) < 0) return false
      }
      return true
    })
  }, [linhasOrdenadas, filtrosCol, checksCol, colunas])

  /**
   * AGRUPAMENTO POR COLUNA — item a0 (09/12/2026)
   * ============================================
   * Quando o usuário escolhe "Agrupar por" no menu de uma coluna, a grade
   * passa a exibir uma linha de TÍTULO por valor distinto, seguida das
   * linhas daquele grupo. Mantém todas as colunas e o rodapé intactos.
   */
  const linhasExibidas = useMemo(() => {
    if (!agruparPor) return linhasComFiltroCol.map((r) => ({ tipo: 'linha' as const, row: r }))
    const col = colunas.filter((c) => c.key === agruparPor)[0]
    if (!col || !col.valorTexto) {
      return linhasComFiltroCol.map((r) => ({ tipo: 'linha' as const, row: r }))
    }
    const saida: Array<{ tipo: 'grupo'; rotulo: string; qtd: number } | { tipo: 'linha'; row: T }> =
      []
    const vistos: Record<string, number> = {}
    const porChave: Record<string, T[]> = {}
    const ordemChaves: string[] = []
    for (const row of linhasComFiltroCol) {
      let k = ''
      try {
        k = String(col.valorTexto(row) || '')
      } catch (_e) {
        k = ''
      }
      if (!porChave[k]) {
        porChave[k] = []
        ordemChaves.push(k)
      }
      porChave[k].push(row)
      vistos[k] = (vistos[k] || 0) + 1
    }
    for (const k of ordemChaves) {
      saida.push({ tipo: 'grupo', rotulo: k || '(vazio)', qtd: vistos[k] || 0 })
      for (const row of porChave[k]) saida.push({ tipo: 'linha', row })
    }
    return saida
  }, [linhasComFiltroCol, agruparPor, colunas])

  /**
   * VALORES DISTINTOS — aposentado em 13/12/2026.
   * Era o alimentador do `<select>` único de filtro. O menu agora usa
   * `opcoesDe()` com checkboxes (item a), que faz a mesma coleta e ainda
   * trata coluna numérica. Mantido o bloco vazio para não deixar referência
   * morta no arquivo.
   */

  /**
   * EXPORTA A GRADE NO FORMATO ESCOLHIDO — itens a / a1 (09/12/2026)
   * ===============================================================
   * Monta as colunas e os valores como TEXTO (o `render` devolve ReactNode,
   * não serve para arquivo) e entrega ao utilitário `exportar-grade`.
   *
   * O cabeçalho que vai no arquivo é o `cabecalhoExport` da tela: empresa,
   * período, lojas e filtros aplicados — o "cabeçalho filtrado" pedido.
   */
  const fazerExport = async (fmt: FormatoExport) => {
    try {
      const cols = colunasVisiveis.map((c) => ({
        titulo: tituloDe(c),
        numerica: c.alinhamento === 'right',
        valor: (row: any) => {
          if (c.valorTexto) return String(c.valorTexto(row) ?? '')
          if (c.valorOrdenacao) {
            const v = c.valorOrdenacao(row)
            return v === null || v === undefined ? '' : String(v)
          }
          return ''
        },
      }))
      const cab = (cabecalhoExport || []).concat([
        { rotulo: 'Emitido em', valor: new Date().toLocaleString('pt-BR') },
      ])
      await exportarGrade(fmt, {
        titulo: tituloExport || 'Grade',
        cabecalho: cab,
        colunas: cols,
        linhas: linhasComFiltroCol as any[],
      })
    } catch (e: any) {
      // eslint-disable-next-line no-console
      console.error('[exportar] falhou', fmt, e)
      alert('Não foi possível exportar: ' + String(e?.message || e))
    }
  }

  const tituloSalvo = (c: ColunaGrid<T>) => {
    const r: any = rotulos[c.key]
    if (r === undefined || r === null || r === '') return null
    /* formato antigo: string pura — usa direto */
    if (typeof r === 'string') return r
    /* formato novo: { texto, origem } — só vale se a origem casa */
    if (r.origem && r.origem !== c.titulo) return null
    return r.texto || null
  }
  const tituloDe = (c: ColunaGrid<T>) => tituloSalvo(c) || c.titulo
  const alinh = (c: ColunaGrid<T>) =>
    c.alinhamento === 'right'
      ? 'text-right'
      : c.alinhamento === 'center'
        ? 'text-center'
        : 'text-left'

  return (
    <div className="relative" ref={refGrade}>
      {/**
       * BUSCA INTERNA E BOTÃO DE COLUNAS — REMOVIDOS DA GRADE (02/12/2026)
       * =================================================================
       * O DONO (item 1): "na grade de grupos, subgrupos e produtos existem 2
       * barras de pesquisa, remover a barra de pesquisa dentro da grade".
       *
       * A tela que chama a grade JÁ tem uma busca (a do modal/N3). Manter uma
       * segunda aqui duplicava o controle e as duas filtravam coisas
       * diferentes — confusão direta para quem usa.
       *
       * O botão "Colunas" também saiu daqui: item 1a pediu para movê-lo para
       * a DIREITA do botão "Gráfico", na toolbar da tela. Por isso o
       * componente passou a expor `abrirColunas` via `onPronto`.
       */}
      <div
        className="overflow-hidden bg-white rounded-xl border"
        style={{ borderColor: '#e5e7eb' }}
      >
        {(menuAberto || menuColunas) && (
          <>
            <div
              className="fixed inset-0 z-[60]"
              onClick={() => {
                setMenuAberto(false)
                if (onFecharColunas) onFecharColunas()
              }}
            />
            <div
              className="fixed right-6 top-[210px] z-[61] w-[300px] bg-white rounded-lg border shadow-xl p-2 max-h-[340px] overflow-auto"
              style={{ borderColor: '#e5e7eb' }}
            >
              <div
                className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b"
                style={{ borderColor: '#f3f4f6' }}
              >
                <span className="text-[10.5px] font-semibold text-gray-600 uppercase tracking-wide">
                  Mover / exibir / renomear
                </span>
                <button
                  type="button"
                  onClick={resetar}
                  className="text-[10px] text-gray-500 hover:text-gray-800 inline-flex items-center gap-1"
                  title="Restaurar padrão"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  padrão
                </button>
              </div>

              {ordem.map((k, idx) => {
                const col = colunas.filter((c) => c.key === k)[0]
                if (!col) return null
                const visivel = ocultas.indexOf(k) < 0
                return (
                  <div
                    key={k}
                    className="flex items-center gap-1.5 px-1 py-1 hover:bg-gray-50 rounded"
                  >
                    {/**
                     * MOVER COLUNA COM SETAS — 18/12/2026 (TAREFA INVENTÁRIO).
                     * =====================================================
                     * O DONO, depois de várias rodadas: "as movimentações de
                     * colunas não estão sendo salvas de forma alguma".
                     *
                     * MEDIDO nesta rodada: a GRAVAÇÃO e a LEITURA sempre
                     * estiveram certas — gravei a ordem à mão no localStorage,
                     * recarreguei e a grade desenhou na ordem gravada. O que
                     * falha é o GESTO de arrastar o `<th>`.
                     *
                     * Estas setas são o caminho que não depende de
                     * drag-and-drop: um clique, ordem nova, gravada na hora em
                     * localStorage e no servidor. Se o arrasto falhar de novo
                     * no navegador do dono, ele ainda tem como mover.
                     */}
                    <button
                      type="button"
                      onClick={() => moverNaOrdem(k, -1)}
                      disabled={idx === 0}
                      className="shrink-0 h-4 w-4 inline-flex items-center justify-center rounded text-gray-400 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-25 disabled:hover:bg-transparent"
                      title="Mover para a esquerda"
                      aria-label={'Mover ' + tituloDe(col) + ' para a esquerda'}
                    >
                      <ArrowUp className="h-3 w-3 -rotate-90" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moverNaOrdem(k, 1)}
                      disabled={idx === ordem.length - 1}
                      className="shrink-0 h-4 w-4 inline-flex items-center justify-center rounded text-gray-400 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-25 disabled:hover:bg-transparent"
                      title="Mover para a direita"
                      aria-label={'Mover ' + tituloDe(col) + ' para a direita'}
                    >
                      <ArrowUp className="h-3 w-3 rotate-90" />
                    </button>
                    <input
                      type="checkbox"
                      checked={visivel}
                      disabled={col.fixa}
                      onChange={(e) => {
                        /**
                         * MARCAR "PERSONALIZADA" AO OCULTAR/EXIBIR — 20/12/2026.
                         * =======================================================
                         * O DONO, TAREFA CASHFLOW (b) e OPEX (b): "ao clicar em
                         * ocultar e/ou reorganizar/editar colunas ... nao esta
                         * persistindo/memorizado".
                         *
                         * CAUSA MEDIDA na tela: depois de ocultar `merc_pg`, o
                         * storage ficava com `ocultas:["merc_pg"]` e
                         * `personalizada:false`. Na abertura seguinte, o efeito
                         * do PADRAO do admin via `personalizada=false` e
                         * reaplicava a configuracao dele por cima — o ajuste
                         * sumia, apesar de gravado.
                         *
                         * O checkbox do menu nao marcava `mexeu.current`, que e'
                         * o que vira `personalizada` no efeito de gravacao.
                         * Agora marca: este e' um gesto explicito do usuario,
                         * igual a arrastar ou redimensionar.
                         */
                        mexeu.current = true
                        setOcultas((prev) =>
                          e.target.checked ? prev.filter((x) => x !== k) : prev.concat([k]),
                        )
                      }}
                      className="h-3 w-3 shrink-0"
                      title={col.fixa ? 'Coluna obrigatória' : visivel ? 'Ocultar' : 'Exibir'}
                    />
                    {editandoRotulo === k ? (
                      <input
                        autoFocus
                        value={textoRotulo}
                        onChange={(e) => setTextoRotulo(e.target.value)}
                        onBlur={() => {
                          setRotulos((prev) =>
                            /**
                             * grava { texto, origem } — a origem é o título da
                             * definição nesta tela/nível. Sem isso, dois níveis
                             * que compartilham a mesma `key` brigavam pelo mesmo
                             * rótulo e o cabeçalho ficava vazio (item 3).
                             */
                            Object.assign({}, prev, {
                              [k]: {
                                texto: textoRotulo.trim() || col.titulo,
                                origem: col.titulo,
                              },
                            }),
                          )
                          setEditandoRotulo(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            setRotulos((prev) =>
                              Object.assign({}, prev, { [k]: textoRotulo.trim() || col.titulo }),
                            )
                            setEditandoRotulo(null)
                          }
                          if (e.key === 'Escape') setEditandoRotulo(null)
                        }}
                        className="flex-1 h-6 px-1.5 rounded border text-[11px]"
                        style={{ borderColor: '#d1d5db' }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditandoRotulo(k)
                          setTextoRotulo(tituloDe(col))
                        }}
                        className="flex-1 text-left text-[11px] text-gray-700 truncate hover:text-blue-700"
                        title="Clique para renomear"
                      >
                        {tituloDe(col)}
                        {rotulos[k] && <span className="text-gray-400"> (era {col.titulo})</span>}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* ---- tabela ---- */}
      {/*
        RODAPÉ FIXO — 29/11/2026 (pedido repetido em 8 itens do dono)
        =================================================================
        PROBLEMA: o `<tfoot>` ficava DENTRO deste `div` com `overflow: auto`.
        Com a grade mais alta que a área visível, o total rolava junto com as
        linhas e desaparecia — em todas as telas (produtos dos 5 cards, Perdas,
        Consumo, Inventário, Despesas, Fluxo de Caixa).

        CORREÇÃO: o `div` de rolagem fica só com o `<table>` do corpo; o
        rodapé sai para FORA, num `<table>` separado logo abaixo, alinhado
        pelas mesmas larguras via `<colgroup>`. Assim ele fica sempre visível.

        Detalhe que faz o alinhamento funcionar: o rodapé repete o
        `<colgroup>` com as MESMAS larguras de `colunasVisiveis` — se uma
        coluna for ocultada ou arrastada, os dois lados acompanham.
      */}
      {/**
       * CABEÇALHO FIXO EM TODOS OS NÍVEIS — 07/12/2026
       * =============================================
       * O DONO (item c): "em todos os cards, fixar o cabeçalho das telas no
       * nível 1, 2 e 3 para não mover quando a tela/grade/tabela é rolada".
       *
       * CAUSA: o `sticky top-0` do `<thead>` já existia, mas o `div` só ganha
       * `overflow: auto` quando alguém passa `alturaMax` — e NINGUÉM passava.
       * Sem scroll próprio, o `sticky` se ancora no container externo e o
       * cabeçalho sobe junto com as linhas.
       *
       * CORREÇÃO: dar ao wrapper uma altura máxima própria, derivada da
       * altura da tela, para que a grade role DENTRO dele e o `<thead>` fique
       * preso no topo — em qualquer tela que use `GridConfiguravel`.
       * O rodapé (`<tfoot>`) continua fora, num `<table>` separado, então
       * também não se move.
       */}
      {/**
       * BARRA DE EXPORTAÇÃO — itens a / a1 (09/12/2026)
       * ==============================================
       * O DONO: "dropdown menu no topo direito acima da grade com opções para
       * exportar a grade filtrada com dados do cabeçalho filtrado nos
       * formatos .xlsx, .csv, .pdf e .docx".
       *
       * Exporta o que está NA TELA: `linhasComFiltroCol` (já com busca,
       * ordenação e filtro de coluna aplicados).
       */}
      {exportar && (
        <div className="flex items-center justify-end gap-1.5 px-1 pb-1.5">
          <span className="text-[10px] text-gray-400 mr-auto">
            {linhasComFiltroCol.length} linha(s) prontas para exportar
          </span>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuExport((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-gray-700 hover:bg-gray-50"
              title="Exportar a grade"
            >
              <FileDown className="h-3 w-3" />
              Exportar
              <ChevronDown className="h-2.5 w-2.5 text-gray-400" />
            </button>
            {menuExport && (
              <div className="absolute right-0 z-50 mt-1 w-40 rounded-lg border border-gray-200 bg-white shadow-xl">
                {[
                  { f: 'xlsx' as const, label: 'Excel (.xlsx)' },
                  { f: 'csv' as const, label: 'CSV (.csv)' },
                  { f: 'pdf' as const, label: 'PDF (.pdf)' },
                  { f: 'docx' as const, label: 'Word (.doc)' },
                ].map((o) => (
                  <button
                    key={o.f}
                    type="button"
                    onClick={() => {
                      setMenuExport(false)
                      void fazerExport(o.f)
                    }}
                    className="w-full px-3 py-1.5 text-[11px] text-gray-700 hover:bg-gray-50 text-left"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FAIXA NO CABEÇALHO DA GRADE — item (c), 16/12/2026
          ================================================
          Fica imediatamente acima do <thead>, colada nas colunas que filtra.
          Antes o resumo era uma linha solta acima da grade; o dono pediu que
          ele viesse PARA cá e que a linha solta saísse (item d). */}
      {barraTopo ? (
        <div
          className="px-2 py-1 border-b"
          style={{ borderColor: '#E5E7EB', background: '#FCFDFC' }}
        >
          {barraTopo}
        </div>
      ) : null}

      <div
        ref={refScroll}
        onScroll={(e) => {
          /**
           * A GRADE AVISA O RODAPÉ QUANTO ELA ANDOU — 21/12/2026.
           * É este `scrollLeft` que o rodapé fixo usa no `translateX`,
           * mantendo os totais debaixo das colunas certas.
           */
          const el = e.currentTarget as HTMLDivElement
          const sx = Math.round(el.scrollLeft)
          setScrollX((v) => (v === sx ? v : sx))
        }}
        style={{
          maxHeight: alturaMax || 'calc(100vh - 320px)',
          overflow: 'auto',
        }}
      >
        <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
          <colgroup>
            {colunasVisiveis.map((c) => (
              <col key={c.key} style={{ width: (larguras[c.key] || c.largura) + 'px' }} />
            ))}
          </colgroup>
          <thead className="bg-gray-50 sticky top-0 z-10">
            <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
              {colunasVisiveis.map((c) => {
                const ativa = ordemAtiva && ordemAtiva.key === c.key
                return (
                  <th
                    key={c.key}
                    /**
                     * `data-col` — o rodape se alinha por MEDICAO (24/12/2026).
                     * O `ResizeObserver` le `thead th[data-col]` do corpo e usa
                     * a largura RENDERIZADA como largura do `<col>` do rodape.
                     * Sem este atributo a medicao nao sabe a qual coluna a
                     * largura pertence.
                     */
                    data-col={c.key}
                    draggable
                    onDragStart={() => {
                      arrastouRef.current = true
                      setArrastando(c.key)
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setSobreAlvo(c.key)
                    }}
                    onDragLeave={() => setSobreAlvo((v) => (v === c.key ? null : v))}
                    onDrop={() => {
                      if (arrastando) moverColuna(arrastando, c.key)
                      setArrastando(null)
                      setSobreAlvo(null)
                    }}
                    onDragEnd={() => {
                      setArrastando(null)
                      setSobreAlvo(null)
                    }}
                    className={cn(
                      'relative px-2 py-2 font-semibold text-gray-600 select-none group',
                      alinh(c),
                      c.valorOrdenacao && 'cursor-pointer',
                      sobreAlvo === c.key && arrastando && arrastando !== c.key && 'bg-blue-100',
                      arrastando === c.key && 'opacity-40',
                    )}
                    title={
                      c.valorOrdenacao
                        ? 'Clique para ordenar · arraste para mover'
                        : 'Arraste para mover'
                    }
                    /**
                     * NÃO ORDENAR QUANDO O GESTO FOI ARRASTO — 18/12/2026.
                     * O `<th>` é `draggable` E tem `onClick` que ordena. Num
                     * arrasto real o navegador dispara `click` ao soltar a
                     * coluna, então mover uma coluna também a ORDENAVA — e a
                     * ordem mudava por baixo do arrasto, dando a impressão de
                     * que "não salva". `arrastouRef` marca o gesto.
                     */
                    onClick={() => {
                      if (arrastouRef.current) {
                        arrastouRef.current = false
                        return
                      }
                      clicarTitulo(c)
                    }}
                  >
                    {/**
                     * TÍTULO COM ESPAÇO RESERVADO PARA O MENU — item a (09/12/2026)
                     * ===========================================================
                     * O DONO mandou print: "menu de coluna não está 100% visível
                     * em todos os níveis". O `⌄` ficava POR CIMA do texto e, em
                     * coluna estreita (Subgrupo, 140px), cortava o título.
                     *
                     * Correções:
                     *  · `pr-5` no wrapper: o texto nunca passa por baixo do
                     *    botão;
                     *  · o botão fica sempre visível (opacidade 70%, 100% no
                     *    hover) — antes era `opacity-0` e só existia no hover,
                     *    o que dava a impressão de "não aparece";
                     *  · a alça de redimensionar foi para `right-0` e o botão
                     *    para `right-1`, sem se sobreporem.
                     */}
                    <span className="inline-flex items-center gap-1 max-w-full pr-5">
                      <GripVertical className="h-2.5 w-2.5 text-gray-300 shrink-0 opacity-0 group-hover:opacity-100" />
                      <span className="truncate" title={c.tooltip || undefined}>
                        {tituloDe(c)}
                      </span>
                      {ativa &&
                        (ordemAtiva.dir === 'asc' ? (
                          <ArrowUp className="h-2.5 w-2.5 shrink-0" />
                        ) : (
                          <ArrowDown className="h-2.5 w-2.5 shrink-0" />
                        ))}
                    </span>

                    {/**
                     * MENU DA COLUNA — item a0 (09/12/2026)
                     * ======================================
                     * O DONO pediu o menu do Sankhya no canto direito do
                     * título: classificar · filtrar · agrupar · fixar.
                     */}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation()
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                        setPosMenu({ x: r.left, y: r.bottom })
                        setMenuColuna((v) => (v === c.key ? null : c.key))
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation()
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                          setPosMenu({ x: r.left, y: r.bottom })
                          setMenuColuna((v) => (v === c.key ? null : c.key))
                        }
                      }}
                      className={cn(
                        'absolute top-1/2 -translate-y-1/2 right-1 inline-flex items-center justify-center h-4 w-4 rounded',
                        'hover:bg-gray-200 cursor-pointer z-10',
                        /* sempre visível: era `opacity-0` e o dono não achava */
                        menuColuna === c.key
                          ? 'opacity-100 bg-gray-200'
                          : 'opacity-70 group-hover:opacity-100',
                      )}
                      title="Opções da coluna"
                      data-gatilho-coluna="1"
                    >
                      <ChevronDown className="h-3 w-3 text-gray-500" />
                    </span>

                    {menuColuna === c.key && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        data-menu-coluna="1"
                        /**
                         * `fixed` EM VEZ DE `absolute` — item a (09/12/2026)
                         * ===============================================
                         * O dropdown ficava DENTRO do `<th>`, que vive num
                         * container com `overflow: auto`. Resultado: o menu era
                         * CORTADO pelo container e aparecia pela metade — foi o
                         * "não está 100% visível" do dono.
                         *
                         * `fixed` escapa do recorte; a posição vem do próprio
                         * clique (abaixo). `right`/`top` aqui são fallback.
                         */
                        className="fixed z-[70] w-56 rounded-lg border border-gray-200 bg-white shadow-xl text-left font-normal"
                        style={{
                          top: Math.min(window.innerHeight - 300, (posMenu?.y || 0) + 22),
                          left: Math.max(
                            8,
                            Math.min(window.innerWidth - 240, (posMenu?.x || 0) - 200),
                          ),
                        }}
                      >
                        <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-gray-400 border-b border-gray-100">
                          {tituloDe(c)}
                        </div>

                        {/* CLASSIFICAR */}
                        {c.valorOrdenacao && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setOrdemAtiva({ key: c.key, dir: 'asc' })
                                setMenuColuna(null)
                              }}
                              className="w-full px-3 py-1.5 text-[11px] text-gray-700 hover:bg-gray-50 text-left flex items-center gap-2"
                            >
                              <ArrowUp className="h-3 w-3 text-gray-500" /> Classificar crescente
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOrdemAtiva({ key: c.key, dir: 'desc' })
                                setMenuColuna(null)
                              }}
                              className="w-full px-3 py-1.5 text-[11px] text-gray-700 hover:bg-gray-50 text-left flex items-center gap-2"
                            >
                              <ArrowDown className="h-3 w-3 text-gray-500" /> Classificar
                              decrescente
                            </button>
                          </>
                        )}

                        {/* FILTRAR POR VALORES — item a, 13/12/2026
                            O dono: o filtro do menu de colunas deve ser CHECKBOX
                            com os valores existentes na coluna, não faixa
                            mín/máx.

                            Antes o menu numérico abria só com "Filtrar faixa"
                            (mín e máx em campos de texto). Agora lista os
                            valores da coluna com caixa de seleção, e a linha
                            passa se o valor dela estiver marcado.

                            GUARDA DE VOLUME: acima de LIMITE_CHECK valores
                            distintos (ex.: R$ Mês com 609 linhas únicas), a
                            lista vira grupos de grandeza — 0 · at\u00e9 10 ·
                            at\u00e9 100 · at\u00e9 1 mil · acima. 609 caixas
                            não são filtro, são a tabela. */}
                        {c.filtravel !== false &&
                          (c.valorTexto || c.valorOrdenacao) &&
                          (() => {
                            const ops = opcoesDe(c.key)
                            const marcados = checksCol[c.key] || []
                            if (!ops.length) return null
                            return (
                              <>
                                <div className="border-t border-gray-100 my-1" />
                                <div className="px-3 py-1 text-[9.5px] font-bold uppercase tracking-wide text-gray-400 flex items-center justify-between">
                                  <span className="flex items-center gap-1">
                                    <SlidersHorizontal className="h-3 w-3" /> Filtrar valores
                                  </span>
                                  {marcados.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setChecksCol((l) => {
                                          const n = { ...l }
                                          delete n[c.key]
                                          return n
                                        })
                                      }
                                      className="text-[9px] font-semibold text-blue-600 hover:underline normal-case"
                                    >
                                      limpar
                                    </button>
                                  )}
                                </div>
                                <div className="max-h-56 overflow-auto px-1 pb-1">
                                  {ops.map((op) => {
                                    const on = marcados.indexOf(op.valor) >= 0
                                    return (
                                      <label
                                        key={op.valor}
                                        className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-gray-50 cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={on}
                                          onChange={() => alternarCheck(c.key, op.valor)}
                                          className="h-3 w-3 rounded border-gray-300 text-blue-600"
                                        />
                                        <span className="text-[11px] text-gray-700 truncate">
                                          {op.rotulo}
                                        </span>
                                      </label>
                                    )
                                  })}
                                </div>
                              </>
                            )
                          })()}

                        {/* FILTRAR — SELECT ÚNICO ANTIGO
                            Substituído pelos checkboxes acima (item a,
                            13/12/2026). Mantido fora para não duplicar o
                            controle no mesmo menu. */}

                        {/* AGRUPAR */}
                        {c.valorTexto && c.agrupavel !== false && (
                          <>
                            <div className="border-t border-gray-100 my-1" />
                            <button
                              type="button"
                              onClick={() => {
                                setAgruparPor((v) => (v === c.key ? null : c.key))
                                setMenuColuna(null)
                              }}
                              className="w-full px-3 py-1.5 text-[11px] text-gray-700 hover:bg-gray-50 text-left flex items-center gap-2"
                            >
                              <Columns3 className="h-3 w-3 text-gray-500" />
                              {agruparPor === c.key ? 'Desagrupar' : 'Agrupar por esta coluna'}
                            </button>
                          </>
                        )}

                        {/* FIXAR */}
                        <div className="border-t border-gray-100 my-1" />
                        <button
                          type="button"
                          onClick={() => {
                            setColunasFixas((l) =>
                              l.indexOf(c.key) >= 0
                                ? l.filter((x) => x !== c.key)
                                : l.concat([c.key]),
                            )
                            setMenuColuna(null)
                          }}
                          className="w-full px-3 py-1.5 text-[11px] text-gray-700 hover:bg-gray-50 text-left flex items-center gap-2"
                        >
                          {colunasFixas.indexOf(c.key) >= 0 ? (
                            <>
                              <PinOff className="h-3 w-3 text-gray-500" /> Liberar coluna
                            </>
                          ) : (
                            <>
                              <Pin className="h-3 w-3 text-gray-500" /> Fixar no início
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* alça de redimensionamento */}
                    <span
                      onMouseDown={(e) => iniciarRedimensao(e, c.key)}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-blue-400/60"
                      title="Arraste para redimensionar"
                    />
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {/**
             * LINHAS COM AGRUPAMENTO E FILTRO DE COLUNA — item a0 (09/12/2026)
             * ==============================================================
             * `linhasExibidas` já vem ordenada, filtrada por coluna e, quando
             * o usuário agrupa, com uma faixa de título por valor distinto.
             */}
            {linhasExibidas.map((item, i) =>
              item.tipo === 'grupo' ? (
                <tr key={'grp-' + item.rotulo + '-' + i} className="bg-gray-50">
                  <td
                    colSpan={colunasVisiveis.length}
                    className="px-2 py-1.5 text-[11px] font-bold text-gray-700"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {item.rotulo}
                    <span className="ml-1.5 font-normal text-gray-400">
                      ({item.qtd} {item.qtd === 1 ? 'linha' : 'linhas'})
                    </span>
                  </td>
                </tr>
              ) : (
                <tr
                  key={chaveLinha(item.row, i)}
                  style={{
                    borderBottom: '1px solid #f3f4f6',
                    /* grifo da linha inteira — CASHFLOW a (21/12/2026) */
                    background: corLinha ? corLinha(item.row) : undefined,
                  }}
                  /*
                    item 0e: clique simples desce de nível. `onRowClick` herda
                    `onDoubleClickLinha` quando não é passado explicitamente.
                  */
                  onClick={acaoLinha ? () => acaoLinha(item.row, i) : undefined}
                  onDoubleClick={acaoLinha ? () => acaoLinha(item.row, i) : undefined}
                  className={acaoLinha ? 'cursor-pointer hover:bg-blue-50/60' : undefined}
                >
                  {colunasVisiveis.map((c) => (
                    <td
                      key={c.key}
                      className={cn('px-2 py-1.5 overflow-hidden', alinh(c), c.className)}
                    >
                      {c.render(item.row, i)}
                    </td>
                  ))}
                </tr>
              ),
            )}
            {linhas.length === 0 && (
              <tr>
                <td
                  colSpan={colunasVisiveis.length}
                  className="px-3 py-6 text-center text-gray-400"
                >
                  {vazio}
                </td>
              </tr>
            )}
          </tbody>
          {/*
            RODAPÉ ALINHADO COM AS COLUNAS VISÍVEIS — correção do item 11
            (29/11/2026).

            PROBLEMA RELATADO PELO DONO
              "O rodapé total da grade '9 lojas no consolidado' está exibindo
               valores diferentes da coluna a que se refere. EX: COLUNA R$ M.A
               com TOTAL de % variação."

            CAUSA
              O `<colgroup>` e o `<thead>` usam `colunasVisiveis` — que respeita
              a ORDEM arrastada e as colunas OCULTAS. O rodapé, porém, era
              `<tfoot>{rodape}</tfoot>`: renderizava o JSX do chamador cru, na
              ordem em que foi escrito. Assim que uma coluna era ocultada ou
              arrastada, o rodapé escorregava uma posição e o valor de "% Var"
              caía sob "R$ M.A" — exatamente o print do dono.

            CORREÇÃO
              O rodapé passa a ser um MAPA por `key` da coluna, e o componente
              monta as células na ordem visível. Quem já passa `rodape` como
              `<tr>` (formato antigo) continua funcionando: nesse caso não há
              como realinhar, então o componente emite um aviso no console em
              desenvolvimento — mas nada quebra.
          */}
        </table>
      </div>

      {/**
       * RODAPÉ FIXO NA VIEWPORT — CORRIGIDO 02/12/2026 (item 6)
       * =====================================================
       * O DONO: "o rodapé só é fixado em todas as telas com rodapé totalizador
       * APÓS rolar a tela até o fim onde o rodapé é exibido".
       *
       * CAUSA: o rodapé estava fora do `div` de rolagem DA GRADE — o que
       * resolve o caso da grade curta. Mas a PÁGINA inteira também rola (cabeçalho,
       * cards, filtros, toolbar). Enquanto a página está no topo, o rodapé fica
       * abaixo da dobra e só aparece quando se rola a página até o fim.
       *
       * CORREÇÃO: `position: sticky; bottom: 0` com fundo opaco. Ele acompanha
       * a viewport durante a rolagem da PÁGINA e para no fim do componente —
       * exatamente o comportamento pedido, e sem cobrir conteúdo (é o último
       * elemento da árvore).
       */}
      {/**
       * RODAPÉ FIXO — 02/12/2026 (item 6, segunda tentativa)
       * ====================================================
       * `sticky` dentro do componente não bastou: o componente está dentro de
       * containers com `overflow` próprio (o modal, o flex do drilldown), e o
       * sticky se ancora no container de rolagem mais próximo — que não é a
       * viewport. Resultado: continuava só no fim.
       *
       * AGORA: `position: fixed` na base da viewport, com a largura medida do
       * próprio componente. Um `ResizeObserver` acompanha a largura (sidebar
       * aberta/fechada, janela redimensionada). Um espaçador do mesmo tamanho
       * ocupa o lugar do rodapé no fluxo, para ele não cobrir a última linha.
       */}
      {rodapePorColuna && (
        <div
          style={{
            overflow: 'hidden',
            position: 'fixed',
            bottom: 0,
            /**
             * Z-INDEX ACIMA DO CONTEUDO, ABAIXO DO PAINEL DE TELA CHEIA.
             * =========================================================
             * O DONO: "O rodape totalizador do N1 continua desalinhado das
             * respectivas colunas" (prints de 14:25 e 14:27).
             *
             * CAUSA MEDIDA: com o painel do card aberto, existem DOIS rodapes
             * fixos na tela — o da grade da PAGINA (atras do painel) e o da
             * grade do PAINEL. Ambos eram `position: fixed; bottom: 0;
             * z-index: 40` contra o painel em `z-20` (que baixou de z-[70]
             * para liberar o dropdown de periodo). O rodape da grade de TRAS
             * passou a desenhar POR CIMA do painel branco, com as colunas e os
             * totais do outro grid — lidos como "desalinhado".
             *
             * AGORA: z-index 10 — acima do conteudo da pagina, abaixo do
             * painel (z-20). Com o painel aberto so' aparece o rodape do grid
             * que esta na frente.
             */
            zIndex: 10,
            background: '#f9fafb',
            boxShadow: '0 -4px 10px -6px rgba(15,23,42,.18)',
            /**
             * LARGURA = A LARGURA UTIL DO CORPO, SEM BARRA DE ROLAGEM.
             * ==========================================================
             * `larguraRodape` ja' vem de `clientWidth` do container que rola
             * (desconta a barra vertical). Antes de existir a medicao o valor
             * era 0 e o `undefined` deixava o rodape com a largura do
             * viewport — dai o desalinhamento na primeira renderizacao.
             */
            width: larguraRodape ? larguraRodape + 'px' : undefined,
            left: posicaoRodape ? posicaoRodape + 'px' : 0,
          }}
        >
          <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
            <colgroup>
              {/**
               * LARGURA VEM DA MEDICAO DO CORPO quando existe; senao, do
               * `larguras` salvo. E' o que faz o rodape cair exatamente sob
               * cada coluna, sem recalcular distribuicao.
               */}
              {colunasVisiveis.map((c) => (
                <col
                  key={c.key}
                  style={{
                    width: (largurasReais[c.key] || larguras[c.key] || c.largura) + 'px',
                  }}
                />
              ))}
            </colgroup>
            <tbody>
              {/**
               * O MESMO DESLOCAMENTO HORIZONTAL DA GRADE — 21/12/2026.
               * `translateX(-scrollX)` faz o rodapé andar junto com as
               * colunas. Sem isto, os totais ficavam presos na posição
               * inicial assim que a grade era rolada para o lado.
               */}
              <tr
                style={{
                  background: '#f9fafb',
                  borderTop: '2px solid #e5e7eb',
                  transform: 'translateX(' + -scrollX + 'px)',
                }}
              >
                {/**
                 * MESMA CAIXA E MESMO ALINHAMENTO DO CORPO — item c, 24/12/2026.
                 * ============================================================
                 * O DONO: "O rodape totalizador do N1 continua desalinhado das
                 * respectivas colunas".
                 *
                 * TRES DEFEITOS MEDIDOS comparando o `<td>` do corpo com o do
                 * rodape:
                 *  1) PADDING DIFERENTE: corpo `px-2` (8px), rodape `px-1.5`
                 *     (6px). O conteudo do rodape comeca 2px antes e, nas
                 *     colunas a direita, 2px depois — o erro se acumula e
                 *     aparece no print como numero fora da coluna.
                 *  2) ALINHAMENTO `center` IGNORADO: corpo usa `alinh(c)` com
                 *     left/right/CENTER; o rodape tratava so' right e jogava
                 *     `center` para a esquerda. As colunas Cod e a de icone
                 *     (centro) desalinhavam sempre.
                 *  3) FONTE/PESO: rodape `text-[10.5px]`, corpo `text-[11px]`
                 *     — larguras de texto diferentes dentro da mesma coluna.
                 *
                 * AGORA: mesma classe de padding do corpo (`px-2`), mesma
                 * funcao `alinh()` (left/right/center) e mesmo tamanho de
                 * fonte. A `tableLayout: fixed` + `colgroup` iguais ja'
                 * estavam corretos.
                 */}
                {colunasVisiveis.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-2 py-2 text-[11px] tabular-nums font-bold text-gray-900 overflow-hidden',
                      alinh(c),
                      c.className,
                    )}
                  >
                    {rodapePorColuna[c.key] ?? null}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {/* formato antigo (rodapé cru): segue dentro da tabela, sem fixação */}
      {!rodapePorColuna && rodape && (
        <div>
          <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
            <colgroup>
              {colunasVisiveis.map((c) => (
                <col key={c.key} style={{ width: (larguras[c.key] || c.largura) + 'px' }} />
              ))}
            </colgroup>
            <tfoot>{rodape}</tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
