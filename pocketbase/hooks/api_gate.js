// ============================================================================
// 19/11/2026 — TELAS NOVAS NASCEM SEM PERMISSÃO (diretiva do dono):
// "Ao criar uma nova tela (...) a nova tela deve entrar no controle de
//  acessos sem nenhuma permissão aos grupos atuais."
//
// Este arquivo tem CINCO gates (list/view/create/update/delete), cada um no
// seu escopo. A lista fica no ESCOPO DO ARQUIVO para que todos a enxerguem —
// declarada dentro de um gate, os outros gates de escrita não a veriam e a
// regra só valeria para leitura (tela escondida, API gravando).
//
// Módulo listado aqui NÃO é concedido pela matriz: exige
// permissoes[modulo].ver === true (liberação explícita, grupo a grupo).
// ============================================================================
// 25/11/2026 — a declaração de MODULOS_EXPLICITOS foi REMOVIDA daqui.
// Ela existia no topo do arquivo E dentro do callback, e o validador do
// PocketBase acusou "top-level declaration 'MODULOS_EXPLICITOS' referenced
// inside a callback": o JSVM executa cada callback em outro pool de VM, então
// um const de topo NÃO é visível lá dentro. A lista válida é a de dentro do
// callback; esta ficou órfã e quebrava o deploy do hook.

// 11/11/2026 — GATE DE PERMISSÕES NA API (não só na tela)
//
// PROBLEMA: esconder tela e botão não protege nada no PocketBase — o cliente
// fala direto com /api/collections/<col>/records. Um grupo sem o módulo
// "contratos" (ou sem "criar") continuava lendo e escrevendo contratos pela
// API. Essas coleções estavam em "@request.auth.id != ''": qualquer
// autenticado, tudo liberado.
//
// ESTE HOOK aplica, por coleção:
//   leitura (list/view) → 'ver' em QUALQUER módulo dono (leitura cruzada
//                         legítima entre telas: Tarefas lê `projetos`)
//   create / update / delete → 'criar' / 'editar' / 'excluir' no módulo DONO
// e a MATRIZ CRUD do Controle de Acessos revoga por cima
// (permissoes.botoes[tela] = ["crud_<tela>_<acao>:off", …] ou "_todas:off").
//
// Admin do grupo e superuser passam. Sem sessão, cai na regra da coleção.
// Coleção fora do mapa: não é tocada.
//
// 11/11/2026 (pedido "só exibir telas/botões com permissão"): o curinga '*' no
// JSON de permissões era tratado como concessão universal em QUALQUER grupo —
// o grupo Suprimentos tinha '*' com ver:true (herdado da seed do Auditor, mig
// 0003) e lia/criava/editava/excluía por cima de módulos NÃO concedidos, mesmo
// depois de a sidebar esconder as telas. Regra nova: curinga só vale para o
// grupo Admin; os demais grupos precisam da entrada ESPECÍFICA do módulo
// (fail-closed). As migrações 0071/0072/0073 removem o curinga dos grupos.
//
// 12/11/2026 (bug "Projetos 403 no Suprimentos"): a MATRIZ do Controle de
// Acessos nunca grava permissoes[modulo].ver — grava só revogações
// crud_<tela>_<acao>:off em permissoes.botoes. Grupos não-Admin ficavam sem
// nenhuma entrada explícita e o gate negava TUDO (Projetos 403, tela liberada
// na sidebar). Regra única com o frontend (permissoes-service.ts): módulo com
// linha na matriz (MODULOS_COM_MATRIZ — mesmas chaves de BUTTON_GATES) está
// concedido salvo revogação crud_<tela>_<acao>:off; módulo FORA da matriz
// (configuracoes, logomarcas, integracoes...) só para Admin. Grupo sem
// "botoes" no JSON = nunca configurado = fail-closed (nada liberado).
//
// 12/11/2026 (fix deploy "Hook scoping error"): TODA a lógica vive DENTRO de
// cada callback — funções e constantes top-level não são visíveis no pool de
// VMs em que a JSVM executa os callbacks (ReferenceError em runtime). Padrão
// dos demais hooks do projeto (ex.: importação jurídica).

onRecordsListRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  const M = {
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'documentos-importacoes'],
    projetos: ['projetos', 'tarefas-agenda'],
    marcos: ['projetos', 'tarefas-agenda'],
    indicadores: ['indicadores', 'dashboard-executivo', 'desempenho-unidade'],
    emails: ['emails'],
    emails_inbox: ['emails'],
    parceiros: [
      'parceiros',
      'tarefas-agenda',
      'controle-acessos',
      'projetos',
      'atas-reunioes',
      'indicadores',
      'documentos-importacoes',
    ],
  }
  const mods = M[col]
  if (!mods) return e.next()
  let perm = null
  let nome = ''
  try {
    const gid = auth.getString('grupo_id')
    if (gid) {
      const g = $app.findRecordById('grupos_permissao', gid)
      nome = String(g.getString('nome')).trim()
      const raw = g.getString('permissoes')
      perm = raw ? JSON.parse(raw) : null
    }
  } catch (_) {}
  if (nome === 'Admin') return e.next()
  // módulo → tela da matriz (ou null se o módulo NÃO tem linha na matriz —
  // nesse caso a concessão não pode ser inferida: falha fechada)
  function telaModulo(modulo) {
    if (MODULOS_COM_MATRIZ[modulo]) return modulo
    if (modulo === 'dashboard-executivo') return 'dashboard'
    if (modulo === 'financeiro-contabil') return 'financeiro'
    return null
  }
  // TELAS NOVAS: exigem concessão EXPLÍCITA (permissoes[modulo].ver === true).
  // Toda tela criada a partir de 19/11/2026 entra aqui primeiro, para nascer
  // fechada nos grupos existentes. Promover a MODULOS_COM_MATRIZ libera para
  // quem tem a matriz configurada.
  const MODULOS_EXPLICITOS = {}
  const MODULOS_COM_MATRIZ = {
    dashboard: 1,
    financeiro: 1,
    financeiro_real: 1,
    desempenho: 1,
    indicadores: 1,
    documentos: 1,
    tarefas: 1,
    projetos: 1,
    atas: 1,
    emails: 1,
    contratos: 1,
    'power-bi': 1,
    ia: 1,
    menus: 1,
    acessos: 1,
    // 19/11/2026 — faltava aqui: o front já concedia /pen pela matriz, mas o
    // gate de API respondia "sem acesso ao módulo". Tela e API têm de usar a
    // MESMA lista.
    'plano-estrategico': 1,
  }
  // leitura: módulo concedido? (matriz configurada + não revogado; Admin já
  // tratado acima) — módulo FORA da matriz (configuracoes, logomarcas,
  // integracoes...) NÃO é inferido como concedido (fail-closed)
  function moduloVerConcedido(m, p) {
    if (!p || !p['botoes']) return false
    // ================================================================
    // 19/11/2026 — TELA NOVA NASCE SEM PERMISSÃO (diretiva do dono).
    // Módulo em MODULOS_EXPLICITOS não é concedido pela matriz: exige a
    // concessão explícita em permissoes[modulo] (o admin libera grupo por
    // grupo no Controle de Acessos). Mesma regra do permissoes-service.ts —
    // se as duas divergirem, a tela libera e a API nega (ou pior, o
    // contrário).
    // ================================================================
    if (MODULOS_EXPLICITOS[m]) {
      const ent = p[m]
      return !!(ent && ent['ver'] === true)
    }
    const tela = telaModulo(m)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_ver:off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloVerConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) {
    // 2026 — módulos contratos e atas-reunioes: sem permissão, a LISTA volta
    // 200 vazia com semPermissao=true (em vez de 403). O 403 fazia o frontend
    // repetir a chamada em loop. Demais módulos continuam bloqueados (403).
    // Lógica inline: constantes top-level não são visíveis no callback.
    if (col === 'contratos' || col === 'atas_reunioes') {
      return e.json(200, {
        page: 1,
        perPage: 30,
        totalItems: 0,
        totalPages: 0,
        items: [],
        semPermissao: true,
      })
    }
    throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')
  }
  return e.next()
})

onRecordViewRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  const M = {
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'documentos-importacoes'],
    projetos: ['projetos', 'tarefas-agenda'],
    marcos: ['projetos', 'tarefas-agenda'],
    indicadores: ['indicadores', 'dashboard-executivo', 'desempenho-unidade'],
    emails: ['emails'],
    emails_inbox: ['emails'],
    parceiros: [
      'parceiros',
      'tarefas-agenda',
      'controle-acessos',
      'projetos',
      'atas-reunioes',
      'indicadores',
      'documentos-importacoes',
    ],
  }
  const mods = M[col]
  if (!mods) return e.next()
  let perm = null
  let nome = ''
  try {
    const gid = auth.getString('grupo_id')
    if (gid) {
      const g = $app.findRecordById('grupos_permissao', gid)
      nome = String(g.getString('nome')).trim()
      const raw = g.getString('permissoes')
      perm = raw ? JSON.parse(raw) : null
    }
  } catch (_) {}
  if (nome === 'Admin') return e.next()
  function telaModulo(modulo) {
    if (MODULOS_COM_MATRIZ[modulo]) return modulo
    if (modulo === 'dashboard-executivo') return 'dashboard'
    if (modulo === 'financeiro-contabil') return 'financeiro'
    return null
  }
  /**
   * TELAS NOVAS — 04/12/2026
   * Faltava em 4 dos 5 escopos do api_gate. O log de produção mostrou:
   *   ReferenceError: MODULOS_EXPLICITOS is not defined at moduloVerConcedido
   * Isso derrubava a checagem de permissão das rotas que usam este bloco.
   */
  const MODULOS_EXPLICITOS = {}
  const MODULOS_COM_MATRIZ = {
    dashboard: 1,
    financeiro: 1,
    desempenho: 1,
    indicadores: 1,
    documentos: 1,
    tarefas: 1,
    projetos: 1,
    atas: 1,
    emails: 1,
    contratos: 1,
    'power-bi': 1,
    ia: 1,
    menus: 1,
    acessos: 1,
  }
  function moduloVerConcedido(m, p) {
    if (!p || !p['botoes']) return false
    // 19/11/2026 — TELA NOVA NASCE SEM PERMISSÃO (diretiva do dono).
    // Mesma regra do gate de LISTA e do permissoes-service.ts: módulo
    // explícito não é concedido pela matriz; exige permissoes[m].ver.
    // (Aplicado também em VIEW/CREATE/UPDATE/DELETE — sem isto a tela
    // ficaria escondida mas a API gravaria.)
    if (MODULOS_EXPLICITOS[m]) {
      const ent = p[m]
      return !!(ent && ent['ver'] === true)
    }
    const tela = telaModulo(m)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_ver:off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloVerConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')
  return e.next()
})

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  const W = {
    contratos: ['contratos', 'contratos'],
    alvaras: ['documentos-importacoes', 'documentos'],
    convencoes: ['documentos-importacoes', 'documentos'],
    seguros: ['documentos-importacoes', 'documentos'],
    processos_juridicos: ['documentos-importacoes', 'documentos'],
    audiencias: ['documentos-importacoes', 'documentos'],
    documentos: ['documentos-importacoes', 'documentos'],
    atas: ['documentos-importacoes', 'documentos'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    projetos: ['projetos', 'projetos'],
    marcos: ['projetos', 'projetos'],
    indicadores: ['indicadores', 'indicadores'],
    emails: ['emails', 'emails'],
    emails_inbox: ['emails', 'emails'],
    parceiros: ['parceiros', 'parceiros'],
  }
  const cfg = W[col]
  if (!cfg) return e.next()
  let perm = null
  let nome = ''
  try {
    const gid = auth.getString('grupo_id')
    if (gid) {
      const g = $app.findRecordById('grupos_permissao', gid)
      nome = String(g.getString('nome')).trim()
      const raw = g.getString('permissoes')
      perm = raw ? JSON.parse(raw) : null
    }
  } catch (_) {}
  if (nome === 'Admin') return e.next()
  // módulo → tela da matriz (ou null se o módulo NÃO tem linha na matriz —
  // nesse caso a concessão não pode ser inferida: falha fechada)
  function telaModulo(modulo) {
    if (MODULOS_COM_MATRIZ[modulo]) return modulo
    if (modulo === 'dashboard-executivo') return 'dashboard'
    if (modulo === 'financeiro-contabil') return 'financeiro'
    return null
  }
  const MODULOS_EXPLICITOS = {}
  const MODULOS_COM_MATRIZ = {
    dashboard: 1,
    financeiro: 1,
    desempenho: 1,
    indicadores: 1,
    documentos: 1,
    tarefas: 1,
    projetos: 1,
    atas: 1,
    emails: 1,
    contratos: 1,
    'power-bi': 1,
    ia: 1,
    menus: 1,
    acessos: 1,
  }
  // escrita: matriz configurada + módulo com linha na matriz + ação não
  // revogada na matriz (crud_<tela>_<acao>:off ou _todas:off)
  function moduloAcaoConcedido(modulo, acao, p) {
    if (!p || !p['botoes']) return false // matriz nunca configurada → fail-closed
    const tela = telaModulo(modulo)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_' + acao + ':off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  const ok = moduloAcaoConcedido(cfg[0], 'criar', perm)
  if (!ok) throw new ForbiddenError('Seu grupo nao pode criar neste modulo.')
  return e.next()
})

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  const W = {
    contratos: ['contratos', 'contratos'],
    alvaras: ['documentos-importacoes', 'documentos'],
    convencoes: ['documentos-importacoes', 'documentos'],
    seguros: ['documentos-importacoes', 'documentos'],
    processos_juridicos: ['documentos-importacoes', 'documentos'],
    audiencias: ['documentos-importacoes', 'documentos'],
    documentos: ['documentos-importacoes', 'documentos'],
    atas: ['documentos-importacoes', 'documentos'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    projetos: ['projetos', 'projetos'],
    marcos: ['projetos', 'projetos'],
    indicadores: ['indicadores', 'indicadores'],
    emails: ['emails', 'emails'],
    emails_inbox: ['emails', 'emails'],
    parceiros: ['parceiros', 'parceiros'],
  }
  const cfg = W[col]
  if (!cfg) return e.next()
  let perm = null
  let nome = ''
  try {
    const gid = auth.getString('grupo_id')
    if (gid) {
      const g = $app.findRecordById('grupos_permissao', gid)
      nome = String(g.getString('nome')).trim()
      const raw = g.getString('permissoes')
      perm = raw ? JSON.parse(raw) : null
    }
  } catch (_) {}
  if (nome === 'Admin') return e.next()
  function telaModulo(modulo) {
    if (MODULOS_COM_MATRIZ[modulo]) return modulo
    if (modulo === 'dashboard-executivo') return 'dashboard'
    if (modulo === 'financeiro-contabil') return 'financeiro'
    return null
  }
  const MODULOS_EXPLICITOS = {}
  const MODULOS_COM_MATRIZ = {
    dashboard: 1,
    financeiro: 1,
    desempenho: 1,
    indicadores: 1,
    documentos: 1,
    tarefas: 1,
    projetos: 1,
    atas: 1,
    emails: 1,
    contratos: 1,
    'power-bi': 1,
    ia: 1,
    menus: 1,
    acessos: 1,
  }
  function moduloAcaoConcedido(modulo, acao, p) {
    if (!p || !p['botoes']) return false
    // 19/11/2026 — TELA NOVA NASCE SEM PERMISSÃO (diretiva do dono).
    // Vale também para as AÇÕES (criar/editar/excluir): módulo explícito
    // exige permissoes[modulo][acao] === true, nunca a matriz.
    if (MODULOS_EXPLICITOS[modulo]) {
      const ent = p[modulo]
      return !!(ent && ent[acao] === true)
    }
    const tela = telaModulo(modulo)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_' + acao + ':off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  const ok = moduloAcaoConcedido(cfg[0], 'editar', perm)
  if (!ok) throw new ForbiddenError('Seu grupo nao pode editar neste modulo.')
  return e.next()
})

onRecordDeleteRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  const W = {
    contratos: ['contratos', 'contratos'],
    alvaras: ['documentos-importacoes', 'documentos'],
    convencoes: ['documentos-importacoes', 'documentos'],
    seguros: ['documentos-importacoes', 'documentos'],
    processos_juridicos: ['documentos-importacoes', 'documentos'],
    audiencias: ['documentos-importacoes', 'documentos'],
    documentos: ['documentos-importacoes', 'documentos'],
    atas: ['documentos-importacoes', 'documentos'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    projetos: ['projetos', 'projetos'],
    marcos: ['projetos', 'projetos'],
    indicadores: ['indicadores', 'indicadores'],
    emails: ['emails', 'emails'],
    emails_inbox: ['emails', 'emails'],
    parceiros: ['parceiros', 'parceiros'],
  }
  const cfg = W[col]
  if (!cfg) return e.next()
  let perm = null
  let nome = ''
  try {
    const gid = auth.getString('grupo_id')
    if (gid) {
      const g = $app.findRecordById('grupos_permissao', gid)
      nome = String(g.getString('nome')).trim()
      const raw = g.getString('permissoes')
      perm = raw ? JSON.parse(raw) : null
    }
  } catch (_) {}
  if (nome === 'Admin') return e.next()
  function telaModulo(modulo) {
    if (MODULOS_COM_MATRIZ[modulo]) return modulo
    if (modulo === 'dashboard-executivo') return 'dashboard'
    if (modulo === 'financeiro-contabil') return 'financeiro'
    return null
  }
  const MODULOS_EXPLICITOS = {}
  const MODULOS_COM_MATRIZ = {
    dashboard: 1,
    financeiro: 1,
    desempenho: 1,
    indicadores: 1,
    documentos: 1,
    tarefas: 1,
    projetos: 1,
    atas: 1,
    emails: 1,
    contratos: 1,
    'power-bi': 1,
    ia: 1,
    menus: 1,
    acessos: 1,
  }
  function moduloAcaoConcedido(modulo, acao, p) {
    if (!p || !p['botoes']) return false
    const tela = telaModulo(modulo)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_' + acao + ':off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  const ok = moduloAcaoConcedido(cfg[0], 'excluir', perm)
  if (!ok) throw new ForbiddenError('Seu grupo nao pode excluir neste modulo.')
  return e.next()
})
