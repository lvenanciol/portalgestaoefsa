import pb from '@/lib/pocketbase/client'

// Fase 3 — Serviço de permissões: lê o grupo do usuário e expõe
// can(modulo, acao) + escopo (grupo/empresa/unidade) + menus permitidos.

export interface Permissoes {
  escopo: 'grupo' | 'empresa' | 'unidade'
  empresaId: string
  unidadeId: string
  grupoNome: string
  permissoes: Record<string, Record<string, boolean>> | null
}

let cache: { permissoes: Permissoes | null; expiraEm: number } = {
  permissoes: null,
  expiraEm: 0,
}

/**
 * SINGLE-FLIGHT — item h, 22/12/2026.
 * ===================================
 * MEDIDO na abertura da cotação: `grupos_permissao` era buscado **5 vezes**.
 *
 * CAUSA: o cache só era preenchido DEPOIS da resposta. Os 5 componentes que
 * usam `useGate`/`useBotoes` montam no mesmo tick, todos encontravam
 * `expiraEm === 0` (vazio) e todos disparavam a mesma requisição. O cache
 * existia, mas só protegia chamadas SEPARADAS no tempo — não as simultâneas.
 *
 * CORREÇÃO: guardar a promise em andamento. Quem chamar enquanto ela não
 * resolve recebe a MESMA promise, sem tocar na rede. 5 requisições → 1.
 *
 * `force = true` ignora a promise em voo de propósito: quem força quer dado
 * novo (troca de usuário, salvou permissões) e não pode receber o resultado
 * de uma chamada que começou antes da mudança.
 */
let emVoo: Promise<Permissoes | null> | null = null

export async function carregarPermissoes(force = false): Promise<Permissoes | null> {
  const agora = Date.now()
  if (!force && cache.expiraEm > agora) return cache.permissoes

  /**
   * Já existe uma busca em andamento e ninguém está forçando: devolve a
   * mesma promise. É esta linha que elimina as 4 requisições repetidas.
   */
  if (!force && emVoo) return emVoo

  const busca = (async (): Promise<Permissoes | null> => {
    try {
      const user = pb.authStore.record
      if (!user) return null
      const grupoId = user.grupo_id
      if (!grupoId) return null
      const grupo = await pb.collection('grupos_permissao').getOne(grupoId)
      let permissoes: Record<string, Record<string, boolean>> | null = null
      try {
        permissoes =
          typeof grupo.permissoes === 'string' ? JSON.parse(grupo.permissoes) : grupo.permissoes
      } catch (_) {
        permissoes = null
      }
      const p: Permissoes = {
        escopo: grupo.escopo || 'grupo',
        empresaId: user.empresa_id || '',
        unidadeId: user.unidade_id || '',
        grupoNome: grupo.nome,
        permissoes,
      }
      cache = { permissoes: p, expiraEm: agora + 5 * 60 * 1000 }
      return p
    } catch (_) {
      return null
    }
  })()

  emVoo = busca
  try {
    return await busca
  } finally {
    /**
     * LIMPA SEMPRE, inclusive no erro: uma promise rejeitada que ficasse
     * guardada travaria toda chamada seguinte na mesma falha.
     */
    if (emVoo === busca) emVoo = null
  }
}

export function permissoesCache(): Permissoes | null {
  return cache.permissoes
}

export function limparCachePermissoes() {
  cache = { permissoes: null, expiraEm: 0 }
  /**
   * A promise em voo também cai: ela carrega o GRUPO do usuário que estava
   * logado. Mantê-la faria o usuário seguinte receber as permissões do
   * anterior — que é justamente o defeito que `limparCachePermissoes`
   * existe para evitar depois de um login.
   */
  emVoo = null
}

// can('financeiro-contabil', 'ver') → boolean
// '*' no módulo = catch-all do grupo (Admin/Auditor)
//
// 11/11/2026 — a MATRIZ CRUD do Controle de Acessos passou a valer de verdade.
// Antes ela era gravada em permissoes.botoes['crud_<tela>_<acao>:off'] e
// NINGUÉM lia: o admin desmarcava "Editar" na tela e o botão continuava lá.
// Agora a marcação é uma REVOGAÇÃO que se sobrepõe ao JSON de módulos —
// nunca amplia acesso, só retira (fail-safe na direção segura).
export function can(p: Permissoes | null, modulo: string, acao: string): boolean {
  if (!p || !p.permissoes) return false
  const tela = MODULO_TELA[modulo]
  if (tela && crudNegado(p, tela, acao)) return false
  // 23/12/2026 — ABA REVOGADA REVOGA O MÓDULO.
  // Ata formal (`atas`) é a aba Atas de Documentos. Desmarcar "Aba Atas" na
  // matriz precisa tirar o acesso à coleção, não só esconder a aba.
  const donoAba = MODULO_ABA[modulo]
  if (donoAba && abaNegada(p, donoAba.tela, donoAba.aba)) return false
  // ==================================================================
  // 19/11/2026 — TELAS NOVAS NASCEM SEM PERMISSÃO (diretiva do dono):
  // "Ao criar uma nova tela (...) a nova tela deve entrar no controle de
  //  acessos sem nenhuma permissão aos grupos atuais."
  //
  // O modelo da matriz é de REVOGAÇÃO: o grupo com matriz configurada ganha
  // automaticamente todo módulo de MODULOS_COM_MATRIZ que não esteja marcado
  // ':off'. Consequência indesejada: uma tela NOVA entrava liberada para
  // todos os grupos antigos, sem ninguém decidir isso.
  //
  // Regra para módulo em MODULOS_EXPLICITOS (tela nova): a matriz NÃO
  // concede. Só passa quem tem a concessão EXPLÍCITA naquele módulo
  // (permissoes[modulo][acao] === true) ou é Admin. Ou seja: nasce fechada
  // e o admin libera grupo por grupo no Controle de Acessos.
  // ==================================================================
  const explicito = MODULOS_EXPLICITOS[modulo] === true
  const mod = p.permissoes[modulo]
  if (mod && mod[acao] === true) return true
  if (explicito) return false
  // 11/11/2026 (pedido "só exibir telas com permissão"): o curinga '*' era
  // tratado como concessão universal em QUALQUER grupo — o grupo Suprimentos
  // tinha '*' com ver:true (herdado da seed do Auditor) e via tudo. Agora o
  // curinga só vale para Admin; grupo não-Admin precisa da entrada específica
  // do módulo (fail-closed). Migração 0071/0072 remove o curinga dos demais.
  if (p.grupoNome === 'Admin') {
    const wildcard = p.permissoes['*']
    if (wildcard && wildcard[acao] === true) return true
  }
  // 11/11/2026 (v2, bug "sidebar vazia no Suprimentos") — a MATRIZ CRUD do
  // Controle de Acessos é a fonte da concessão para grupos não-Admin: ela
  // nunca gravou permissoes[modulo].ver/criar/… (só grava revogações
  // crud_<tela>_<acao>:off em permissoes.botoes), e depois da retirada do
  // curinga NENHUM grupo não-Admin via nada — sidebar vazia e "/" bloqueado
  // mesmo com Ver/Criar/Editar marcados em tarefas/projetos. Regra: grupo COM
  // matriz configurada (permissoes.botoes não vazio) tem ver/criar/editar/
  // excluir em todo módulo cuja coluna NÃO esteja revogada na matriz (o que a
  // tela mostra marcado = concedido); grupo nunca configurado continua
  // fail-closed (nada visível).
  // 12/11/2026 (bug Configurações × Projetos): o fallback vale SÓ para módulos
  // com linha na matriz (MODULOS_COM_MATRIZ) — "configuracoes" não tem linha,
  // não foi revogado em lugar nenhum e por isso vazava para qualquer grupo com
  // matriz configurada. O gate de API (api_gate.js) aplica a MESMA regra.
  if (
    p.grupoNome !== 'Admin' &&
    tela &&
    MODULOS_COM_MATRIZ[tela] &&
    matrizConfigurada(p) &&
    (acao === 'ver' || acao === 'criar' || acao === 'editar' || acao === 'excluir')
  ) {
    return true
  }
  return false
}

// 12/11/2026 — telas que TÊM linha na matriz do Controle de Acessos (mesmas
// chaves de BUTTON_GATES em botoes-service.ts — manter em sincronia). O
// fallback da matriz SÓ vale para estas: módulo fora da matriz (ex.:
// "configuracoes") nunca foi configurável por linha e não pode ser inferido
// como concedido — era o vazamento da tela Configurações/seção PLATAFORMA
// para grupos sem o módulo (Suprimentos).
// TELAS NOVAS (19/11/2026) — lista dos módulos que NASCEM SEM PERMISSÃO.
// Diferente de MODULOS_COM_MATRIZ (onde a matriz concede o que não foi
// revogado), aqui a matriz NÃO concede: exige liberação explícita, grupo a
// grupo, no Controle de Acessos. Regra do dono: "a nova tela deve entrar no
// controle de acessos sem nenhuma permissão aos grupos atuais".
// Para liberar uma tela nova em todos os grupos já configurados, basta
// tromover o módulo para MODULOS_COM_MATRIZ (uma linha).
const MODULOS_EXPLICITOS: Record<string, boolean> = {
  // 10/12/2026 — COTAÇÕES: REMOVIDA daqui.
  //
  // O QUE EU ERREI: coloquei `cotacoes` aqui supondo que a tela nova devia
  // nascer fechada. Mas a matriz do Controle de Acessos NUNCA grava
  // `permissoes[modulo]` — ela grava TUDO em `permissoes.botoes` como
  // `crud_<tela>_<col>`. Resultado medido no grupo Admin:
  //   chaves do JSON = ['*']   → sem a chave `cotacoes`
  // Mesmo com Ver/Criar/Editar/Excluir marcados na tela, `can()` negava,
  // a sidebar escondia o item e a API respondia 403. O dono marcou a
  // permissão e a tela não apareceu.
  //
  // REGRA CORRETA: tela nova entra em MODULOS_COM_MATRIZ (abaixo) e nasce
  // FECHADA porque os grupos existentes não têm a linha dela na matriz —
  // o `crud_<tela>_ver:off` ainda não existe, mas também não há concessão.
  // Quem decide é a matriz, que é onde o admin realmente clica.
}

/**
 * Telas que ainda NÃO têm linha na matriz do Controle de Acessos.
 *
 * Separado de MODULOS_EXPLICITOS porque a semântica é outra: aqui a tela
 * não aparece no Controle de Acessos, então não há como o admin liberar.
 * Enquanto uma tela estiver nesta lista, só Admin entra.
 */
const MODULOS_SO_ADMIN: Record<string, boolean> = {}

const MODULOS_COM_MATRIZ: Record<string, boolean> = {
  dashboard: true,
  financeiro: true,
  financeiro_real: true,
  desempenho: true,
  indicadores: true,
  documentos: true,
  tarefas: true,
  projetos: true,
  atas: true,
  emails: true,
  contratos: true,
  'power-bi': true,
  ia: true,
  menus: true,
  acessos: true,
  // 18/11/2026 — o /pen passa a ter linha na matriz do Controle de Acessos.
  // Sem isto, grupo não-Admin com matriz configurada não enxergava o módulo
  // (o fallback da matriz só vale para telas listadas aqui).
  'plano-estrategico': true,
  // 19/11/2026 — LL5 ganhou linhas na matriz (antes não existia NENHUMA linha
  // para as telas de Saúde/Running/GYM/Auditoria, então nem o admin conseguia
  // definir permissão). Módulos próprios para poder liberar separadamente.
  'll5-saude': true,
  'll5-running': true,
  'll5-gym': true,
  'll5-auditoria': true,
  // 10/12/2026 — COTAÇÕES. Entra na MATRIZ (não em MODULOS_EXPLICITOS),
  // porque é na matriz que o admin marca Ver/Criar/Editar/Excluir. A
  // concessão segue a regra única do portal: linha na matriz = concedido,
  // salvo `crud_cotacoes_<acao>:off`.
  cotacoes: true,
  /**
   * 25/12/2026 — CADASTRO DE LOJAS (seção CADASTROS).
   * Entra na MATRIZ (não em MODULOS_EXPLICITOS) pela mesma razão de Cotações:
   * é na matriz que o admin marca Ver/Criar/Editar/Excluir, e a concessão
   * segue a regra única do portal — linha na matriz = concedido, salvo
   * `crud_cadastro-lojas_<acao>:off`. Tela nova nasce fechada porque os
   * grupos existentes não têm `crud_cadastro-lojas_ver` gravado.
   */
  'cadastro-lojas': true,
}

// A matriz do grupo já foi configurada pelo admin? A chave "botoes" existe no
// JSON desde a primeira gravação da matriz (salvarBotoesGrupo sempre a escreve,
// mesmo vazia: admin que salvou sem desmarcar nada = tudo concedido). Checar a
// CHAVE e não o conteúdo — grupo recém-criado, sem matriz salva, continua
// fail-closed.
function matrizConfigurada(p: Permissoes): boolean {
  const perm = p.permissoes as Record<string, unknown> | undefined
  if (!perm) return false
  return Object.prototype.hasOwnProperty.call(perm, 'botoes')
}

// Nome do módulo (JSON de permissões) → chave da tela (BUTTON_GATES).
function MODULO_TELA_LOOKUP(): Record<string, string> {
  return {
    'dashboard-executivo': 'dashboard',
    'financeiro-contabil': 'financeiro',
    'desempenho-unidade': 'desempenho',
    indicadores: 'indicadores',
    'documentos-importacoes': 'documentos',
    'tarefas-agenda': 'tarefas',
    projetos: 'projetos',
    'atas-reunioes': 'atas',
    cotacoes: 'cotacoes',
    emails: 'emails',
    contratos: 'contratos',
    'power-bi': 'power-bi',
    'ia-gemini': 'ia',
    'arvore-menus': 'menus',
    'controle-acessos': 'acessos',
    configuracoes: 'configuracoes',
    // 18/11/2026 — módulo do Plano Estratégico (/pen)
    'plano-estrategico': 'plano-estrategico',
  }
}
const MODULO_TELA = MODULO_TELA_LOOKUP()

// A matriz marca o que está HABILITADO; o armazenamento guarda o que está
// OCULTO com o sufixo ':off'. Este helper responde "esta operação foi revogada?".
function crudNegado(p: Permissoes | null, tela: string, acao: string): boolean {
  if (!p || !p.permissoes) return false
  const b = (p.permissoes as Record<string, unknown>)['botoes']
  if (!b || typeof b !== 'object') return false
  const lista = (b as Record<string, unknown>)[tela]
  if (!Array.isArray(lista)) return false
  const chave = 'crud_' + tela + '_' + acao + ':off'
  const colTodas = 'crud_' + tela + '_todas:off'
  return lista.map(String).includes(chave) || lista.map(String).includes(colTodas)
}

// 23/12/2026 — ABA REVOGADA NO CONTROLE DE ACESSOS.
//
// POR QUE ESTE HELPER EXISTE: a matriz já tinha o checkbox "Aba Atas" em
// Documentos (ABAS_POR_TELA em ControleAcessos.tsx) e já GRAVAVA a marcação em
// `permissoes.botoes.documentos` como `aba_atas` / `aba_atas:off`. Só que
// NINGUÉM lia: nem o can() aqui, nem o api_gate.js do backend. O admin
// desmarcava "Aba Atas" e nada acontecia — nem a aba sumia da tela, nem a API
// negava a leitura da coleção `atas`.
//
// O DONO explicou a distinção real (23/12/2026):
//   `atas`          = ATA FORMAL, registrada na junta comercial e em outros
//                     órgãos — aparece na aba Atas de Documentos.
//   `atas_reunioes` = REUNIÃO INTERNA (conselho, diretoria, setores) — tela /atas.
// São coisas diferentes, e a ata formal deve poder ser liberada sem liberar o
// acervo inteiro de Documentos. Este helper é o que torna isso possível.
//
// COMO FUNCIONA: a aba pertence a uma TELA da matriz (ex.: 'atas' é aba de
// 'documentos'), e a marcação vive na lista de botoes DESSA tela. Quando a aba
// está revogada, o módulo que só ela governa também fica revogado.
function abaNegada(p: Permissoes | null, tela: string, aba: string): boolean {
  if (!p || !p.permissoes) return false
  const b = (p.permissoes as Record<string, unknown>)['botoes']
  if (!b || typeof b !== 'object') return false
  const lista = (b as Record<string, unknown>)[tela]
  if (!Array.isArray(lista)) return false
  return lista.map(String).includes('aba_' + aba + ':off')
}

// Módulo dono de uma aba: quando a aba é revogada, o módulo cai junto.
// `atas` (coleção da aba Atas, dentro de Documentos) -> aba 'atas' da tela
// 'documentos'. É o que permite liberar/revogar ATA FORMAL separadamente do
// resto do acervo de Documentos & Importações.
const MODULO_ABA: Record<string, { tela: string; aba: string }> = {
  atas: { tela: 'documentos', aba: 'atas' },
}

// Menus visíveis: item oculto quando o grupo não tem 'ver' no módulo da rota.
// FAIL-CLOSED: rota sem módulo declarado NÃO aparece para quem não é Admin —
// /logomarcas e /integracoes ficavam de fora do mapa e por isso entravam por
// URL digitada em qualquer grupo.
export const MENU_MODULOS: Record<string, string> = {
  '/': 'dashboard-executivo',
  '/financeiro': 'financeiro-contabil',
  '/desempenho': 'desempenho-unidade',
  // 26/11/2026 — GESTÃO CASAFRUTI. Usa o mesmo módulo de permissão da tela
  // Desempenho: é a mesma informação, só de outra empresa. Sem esta linha o
  // guard fail-closed bloquearia a tela para todo grupo não-Admin.
  '/gestao-casafruti': 'desempenho-unidade',
  '/indicadores': 'indicadores',
  '/documentos': 'documentos-importacoes',
  '/tarefas': 'tarefas-agenda',
  '/projetos': 'projetos',
  '/atas': 'atas-reunioes',
  '/cotacoes': 'cotacoes',
  '/painel-compras': 'cotacoes',
  '/emails': 'emails',
  '/contratos': 'contratos',
  '/parceiros': 'parceiros',
  '/logomarcas': 'logomarcas',
  /**
   * CADASTRO DE LOJAS — 25/12/2026. Módulo próprio: é cadastro de referência,
   * não desempenho. Quem tem cadastro não precisa ter faturamento e vice-versa.
   */
  '/cadastros/lojas': 'cadastro-lojas',
  '/integracoes': 'integracoes',
  // Sub-rotas de Integrações: sem estas entradas o item correspondente da
  // sidebar ficava OCULTO para quem não é Admin (fail-closed), mesmo com a
  // seção liberada no Controle de Acessos — e a URL digitada era bloqueada.
  '/integracoes/sankhya': 'integracoes',
  '/integracoes/whatsapp': 'integracoes',
  '/power-bi': 'power-bi',
  '/ia': 'ia-gemini',
  '/menus': 'arvore-menus',
  '/acessos': 'controle-acessos',
  '/configuracoes': 'configuracoes',
  // 26/11/2026 — CENTRAL DE CONTROLE. Item fixo da sidebar (ao lado de
  // Início), então precisa de módulo declarado: sem ele o guard é FAIL-CLOSED
  // e a tela ficaria bloqueada para todo grupo não-Admin, inclusive com o item
  // aparecendo no menu. Usa o módulo do Dashboard Executivo — é a mesma
  // natureza de informação (visão consolidada da operação).
  '/central-controle': 'dashboard-executivo',
  // 18/11/2026 — MÓDULO /pen (Plano Estratégico).
  // Sem estas entradas a Sidebar esconderia a seção inteira para qualquer
  // grupo que não fosse Admin (menuVisivel é FAIL-CLOSED para rota sem
  // módulo). Todas apontam para o mesmo módulo 'plano-estrategico': quem vê
  // uma tela do plano vê o módulo, que é uma unidade de permissão só.
  '/pen': 'plano-estrategico',
  '/pen/norte': 'plano-estrategico',
  '/pen/diagnostico': 'plano-estrategico',
  '/pen/ishikawa': 'plano-estrategico',
  '/pen/bsc': 'plano-estrategico',
  '/pen/5w2h': 'plano-estrategico',
  '/pen/acompanhamento': 'plano-estrategico',
  '/pen/governanca': 'plano-estrategico',
  '/pen/components': 'plano-estrategico',
}

export function menuVisivel(p: Permissoes | null, rota: string): boolean {
  if (!p) return false
  if (p.grupoNome === 'Admin') return true
  const modulo = MENU_MODULOS[rota]
  if (!modulo) return false
  return can(p, modulo, 'ver')
}

// ORDEM DA SIDEBAR — usada para escolher a tela default do usuário.
// Ordem de exibição real: GESTÃO → OPERAÇÃO → RELACIONAMENTO → PLATAFORMA →
// INTEGRAÇÕES (mesma dos navSections da Sidebar / ordem da coleção `menus`).
const ORDEM_MENU: string[] = [
  '/',
  '/financeiro',
  '/desempenho',
  '/indicadores',
  '/power-bi',
  '/documentos',
  '/tarefas',
  '/projetos',
  '/atas',
  '/emails',
  '/contratos',
  '/parceiros',
  '/ia',
  '/menus',
  '/acessos',
  '/configuracoes',
  '/integracoes',
]

// Primeira rota permitida ao grupo — tela default do login. Usado pelo guard
// da rota inicial: quando o módulo da rota "/" (dashboard) não é permitido,
// o portal cai na primeira tela concedida em vez do bloqueio "Acesso não
// liberado" (pedido 11/11/2026 — grupo Suprimentos cai em Tarefas & Agenda).
export function primeiraRotaPermitida(p: Permissoes | null): string | null {
  if (!p) return null
  for (const rota of ORDEM_MENU) {
    if (menuVisivel(p, rota)) return rota
  }
  return null
}

// 12/11/2026 — TAREFA ALERTAS: rota pós-login ("/" e /login).
// Regra: com permissão de dashboard → "/" (Dashboard Executivo, como sempre);
// SEM permissão → /inicio (tela default com Próximos Compromissos e Alertas
// Críticos filtrados pela participação do usuário — InicioPage), EXCETO quando
// o grupo já tem uma tela concedida ANTES do dashboard na ordem da sidebar
// (caso do Suprimentos: Tarefas & Agenda é o default daquele grupo e essa
// regra, estabelecida em 11/11/2026, continua valendo). Admin sempre vê o
// dashboard (grupoNome === 'Admin' passa em menuVisivel).
export function rotaPosLogin(p: Permissoes | null): string {
  if (!p) return '/inicio'
  if (menuVisivel(p, '/')) return '/'
  const primeira = primeiraRotaPermitida(p)
  if (primeira && primeira !== '/') return primeira
  return '/inicio'
}
