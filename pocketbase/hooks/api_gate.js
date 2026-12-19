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
//
// 10/12/2026 — COTAÇÕES (Fase 1). Seis coleções entram nas cinco cópias do
// mapa, e `cotacoes` entra em MODULOS_COM_MATRIZ (NÃO em MODULOS_EXPLICITOS).
// POR QUE ISSO IMPORTA: a matriz do Controle de Acessos grava TUDO em
// permissoes.botoes como `crud_<tela>_<col>`; ela NUNCA cria
// permissoes[modulo]. Colocar `cotacoes` em MODULOS_EXPLICITOS (como fiz na
// primeira versão) exigia uma chave que a tela não sabe criar — o dono marcou
// Ver/Criar/Editar/Excluir e mesmo assim a sidebar escondeu o item e a API
// respondeu 403. Medido no grupo Admin: chaves do JSON = ['*'].

onRecordsListRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const auth = e.auth
  if (!auth) return e.next()
  let col = ''
  try {
    col = String(e.collection.name || '')
  } catch (_) {}
  // 13/12/2026 — mapa de LISTAGEM alinhado à interface: os nomes são as telas
  // da matriz (MODULO_TELA em permissoes-service.ts). Antes, 'documentos-importacoes',
  // 'atas-reunioes', 'tarefas-agenda', 'desempenho-unidade' e 'controle-acessos'
  // não tinham linha em MODULOS_COM_MATRIZ aqui → telaModulo devolvia null e o
  // grupo que a tela liberava levava 403 (frontend repetia a listagem: loop/429).
  const M = {
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos', 'tarefas', 'dashboard-executivo'],
    alvaras: ['documentos', 'atas'],
    convencoes: ['documentos'],
    seguros: ['documentos'],
    processos_juridicos: ['documentos'],
    audiencias: ['documentos', 'atas'],
    documentos: ['documentos', 'financeiro-contabil'],
    atas: ['documentos', 'atas'],
    atas_reunioes: ['atas', 'documentos'],
    cotacoes: ['cotacoes'],
    cotacoes_itens: ['cotacoes'],
    cotacoes_fornecedores: ['cotacoes'],
    cotacoes_propostas: ['cotacoes'],
    cotacoes_propostas_itens: ['cotacoes'],
    cotacoes_eventos: ['cotacoes'],
    projetos: ['projetos', 'tarefas'],
    marcos: ['projetos', 'tarefas'],
    indicadores: ['indicadores', 'dashboard-executivo', 'desempenho'],
    emails: ['emails'],
    emails_inbox: ['emails'],
    parceiros: ['parceiros', 'tarefas', 'acessos', 'projetos', 'atas', 'indicadores', 'documentos'],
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
  // Só entra aqui tela que NÃO tem linha na matriz — não há como o admin
  // liberar, então ela fica restrita ao Admin. Cotação NÃO está aqui: ela tem
  // linha na matriz (ver MODULOS_COM_MATRIZ), que é onde o admin clica.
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
    cotacoes: 1,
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
    // LISTAGEM sem módulo: 200 com lista vazia (paginação zerada), no formato do
    // PocketBase, para o frontend não repetir a chamada em cascata. Registra o bloqueio.
    console.log('[api_gate] bloqueio de modulo (lista) colecao=' + col + ' grupo=' + nome)
    return e.json(200, { page: 1, perPage: 30, totalItems: 0, totalPages: 0, items: [] })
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
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'documentos-importacoes'],
    cotacoes: ['cotacoes'],
    cotacoes_itens: ['cotacoes'],
    cotacoes_fornecedores: ['cotacoes'],
    cotacoes_propostas: ['cotacoes'],
    cotacoes_propostas_itens: ['cotacoes'],
    cotacoes_eventos: ['cotacoes'],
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
  // 19/11/2026 — TELA NOVA NASCE SEM PERMISSÃO (diretiva do dono).
  // Mesma regra do gate de LISTA e do permissoes-service.ts: módulo
  // explícito não é concedido pela matriz; exige permissoes[m].ver.
  // (Aplicado também em VIEW/CREATE/UPDATE/DELETE — sem isto a tela
  // ficaria escondida mas a API gravaria.)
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
    cotacoes: 1,
  }
  function moduloVerConcedido(m, p) {
    if (!p || !p['botoes']) return false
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
    // Sem módulo: 403 Forbidden e log do bloqueio.
    console.log('[api_gate] bloqueio de modulo (visualizacao) colecao=' + col + ' grupo=' + nome)
    throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')
  }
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
  const M = {
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    cotacoes: ['cotacoes'],
    cotacoes_itens: ['cotacoes'],
    cotacoes_fornecedores: ['cotacoes'],
    cotacoes_propostas: ['cotacoes'],
    cotacoes_propostas_itens: ['cotacoes'],
    cotacoes_eventos: ['cotacoes'],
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
    cotacoes: 1,
  }
  function moduloCriarConcedido(m, p) {
    if (!p || !p['botoes']) return false
    if (MODULOS_EXPLICITOS[m]) {
      const ent = p[m]
      return !!(ent && (ent['criar'] === true || ent['ver'] === true))
    }
    const tela = telaModulo(m)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_criar:off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloCriarConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) throw new ForbiddenError('Sem permissao para criar neste modulo.')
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
  const M = {
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    cotacoes: ['cotacoes'],
    cotacoes_itens: ['cotacoes'],
    cotacoes_fornecedores: ['cotacoes'],
    cotacoes_propostas: ['cotacoes'],
    cotacoes_propostas_itens: ['cotacoes'],
    cotacoes_eventos: ['cotacoes'],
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
    cotacoes: 1,
  }
  function moduloEditarConcedido(m, p) {
    if (!p || !p['botoes']) return false
    if (MODULOS_EXPLICITOS[m]) {
      const ent = p[m]
      return !!(ent && (ent['editar'] === true || ent['ver'] === true))
    }
    const tela = telaModulo(m)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_editar:off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloEditarConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) throw new ForbiddenError('Sem permissao para editar neste modulo.')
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
  const M = {
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes', 'atas-reunioes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes', 'atas-reunioes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes', 'atas-reunioes'],
    atas_reunioes: ['atas-reunioes', 'atas'],
    cotacoes: ['cotacoes'],
    cotacoes_itens: ['cotacoes'],
    cotacoes_fornecedores: ['cotacoes'],
    cotacoes_propostas: ['cotacoes'],
    cotacoes_propostas_itens: ['cotacoes'],
    cotacoes_eventos: ['cotacoes'],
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
    cotacoes: 1,
  }
  function moduloExcluirConcedido(m, p) {
    if (!p || !p['botoes']) return false
    if (MODULOS_EXPLICITOS[m]) {
      const ent = p[m]
      return !!(ent && (ent['excluir'] === true || ent['ver'] === true))
    }
    const tela = telaModulo(m)
    if (!tela) return false
    const b = p['botoes']
    if (
      b &&
      Array.isArray(b[tela]) &&
      (b[tela].indexOf('crud_' + tela + '_excluir:off') >= 0 ||
        b[tela].indexOf('crud_' + tela + '_todas:off') >= 0)
    )
      return false
    return true
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloExcluirConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) throw new ForbiddenError('Sem permissao para excluir neste modulo.')
  return e.next()
})
