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
//
// 23/12/2026 — PERMISSÕES INDEPENDENTES: atas × atas_reunioes × documentos.
//
// DIRETIVA DO DONO: "atas_reunioes, atas e documentos-importacoes devem ser
// permissões independentes".
//
// As três são coleções SEPARADAS (criadas em momentos diferentes):
//   `documentos`     — acervo da tela Documentos & Importações (/documentos)
//   `atas`           — atas contábeis/formais (a tela /documentos as exibe na
//                      aba Atas, via DetalheAtaView.tsx)
//   `atas_reunioes`  — reuniões (a tela /atas, AtasReunioesPage.tsx)
//
// O QUE ESTAVA ERRADO (dois defeitos distintos, ambos corrigidos aqui):
//
// (1) DONOS SOBREPOSTOS no mapa. `atas` e `atas_reunioes` listavam um ao outro
//     como módulo dono, e `alvaras`/`audiencias` listavam `atas-reunioes`
//     junto de `documentos-importacoes`. Como a leitura concede com OR entre
//     os donos, quem tinha QUALQUER um dos dois módulos alcançava as duas
//     coleções — as permissões deixavam de ser independentes. Agora cada
//     coleção tem UM dono:
//       atas           -> documentos-importacoes
//       atas_reunioes  -> atas-reunioes
//       alvaras/audiencias/convencoes/seguros/processos_juridicos
//                      -> documentos-importacoes
//     `documentos` mantém dois donos de propósito (documentos-importacoes e
//     financeiro-contabil): o Financeiro lê a mesma coleção pelo mesmo arquivo.
//
// (2) telaModulo DESIGUAL ENTRE AS CINCO CÓPIAS. A cópia do onRecordsListRequest
//     resolvia 10 módulos; as de view/create/update/delete resolviam apenas 2
//     ('dashboard-executivo' e 'financeiro-contabil'). Resultado: para qualquer
//     grupo não-Admin, telaModulo devolvia null nos módulos documentos-
//     importacoes, atas-reunioes, tarefas-agenda, desempenho-unidade,
//     ia-gemini, arvore-menus, controle-acessos e plano-estrategico, e a
//     checagem caía em "sem tela -> false" -> 403 em view/criar/editar/excluir
//     MESMO com a tela liberada na matriz. As cinco cópias agora são idênticas.
//
// Nenhuma permissão de grupo foi alterada por este patch: ele muda o MAPA e a
// resolução módulo->tela, não o JSON de grupos_permissao.

onRecordsListRequest((e) => {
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
    alvaras: ['documentos-importacoes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes'],
    atas_reunioes: ['atas-reunioes'],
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
  const mods = new Map(Object.entries(M)).get(col)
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
    const MODULO_TELA = new Map([
      ['dashboard-executivo', 'dashboard'],
      ['financeiro-contabil', 'financeiro'],
      ['desempenho-unidade', 'desempenho'],
      ['documentos-importacoes', 'documentos'],
      ['tarefas-agenda', 'tarefas'],
      ['atas-reunioes', 'atas'],
      ['ia-gemini', 'ia'],
      ['arvore-menus', 'menus'],
      ['controle-acessos', 'acessos'],
      ['plano-estrategico', 'plano-estrategico'],
    ])
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    if (MODULO_TELA.has(modulo)) return MODULO_TELA.get(modulo)
    if (MODULOS_COM_MATRIZ.has(modulo)) return modulo
    return null
  }
  // espelha can() do frontend, na mesma ordem:
  // (i) revogação na matriz (botoes[tela] com crud_<tela>_ver:off ou _todas:off)
  // (ii) concessão explícita: permissoes[modulo].ver === true
  // (iii) fallback da matriz: tela com linha na matriz + JSON com 'botoes'
  function moduloVerConcedido(m, p) {
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    const PERM = new Map(Object.entries(p && typeof p === 'object' ? p : {}))
    const tela = telaModulo(m)
    const temBotoes = PERM.has('botoes')
    const BOTOES = new Map(
      Object.entries(
        temBotoes && PERM.get('botoes') && typeof PERM.get('botoes') === 'object'
          ? PERM.get('botoes')
          : {},
      ),
    )
    if (tela && Array.isArray(BOTOES.get(tela))) {
      const lista = BOTOES.get(tela)
      if (
        lista.indexOf('crud_' + tela + '_ver:off') >= 0 ||
        lista.indexOf('crud_' + tela + '_todas:off') >= 0
      )
        return false
    }
    // 23/12/2026 — ABA REVOGADA REVOGA O MODULO.
    // Ata FORMAL (`atas`) e a aba "Aba Atas" dentro da tela Documentos. A
    // matriz ja gravava `aba_atas:off` em permissoes.botoes.documentos, mas
    // ninguem lia — o checkbox marcava e nada acontecia. Agora desmarcar a
    // aba tira tambem o acesso a colecao, para a API nao seguir liberando o
    // que a tela esconde. Espelha abaNegada/MODULO_ABA do permissoes-service.
    const DONO_ABA = new Map([['atas', 'documentos']])
    if (DONO_ABA.has(m)) {
      const telaAba = DONO_ABA.get(m)
      if (Array.isArray(BOTOES.get(telaAba))) {
        const listaAba = BOTOES.get(telaAba)
        if (listaAba.indexOf('aba_' + m + ':off') >= 0) return false
      }
    }
    const ent = PERM.get(m)
    if (ent && typeof ent === 'object' && ent.ver === true) return true
    if (tela && MODULOS_COM_MATRIZ.has(tela) && temBotoes) return true
    return false
  }
  let ok = false
  for (let i = 0; i < mods.length; i++) {
    if (moduloVerConcedido(mods[i], perm)) {
      ok = true
      break
    }
  }
  if (!ok) {
    // Sem módulo: 403 Forbidden. Registra o bloqueio no log do hook.
    console.log('[api_gate] bloqueio de modulo (lista) colecao=' + col + ' grupo=' + nome)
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
    casafruti_custo: ['financeiro-contabil', 'desempenho'],
    casafruti_cmv_grupo: ['financeiro-contabil', 'desempenho'],
    contratos: ['contratos', 'documentos-importacoes', 'tarefas-agenda', 'dashboard-executivo'],
    alvaras: ['documentos-importacoes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes'],
    atas_reunioes: ['atas-reunioes'],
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
  const mods = new Map(Object.entries(M)).get(col)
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
    // 23/12/2026 — UNIFICADA: as cinco cópias usam exatamente esta
    // implementação. Antes, a cópia do LIST resolvia 10 módulos e as de
    // view/create/update/delete resolviam 2, o que fazia a API responder 403
    // sempre para grupo não-Admin em documentos-importacoes, atas-reunioes,
    // tarefas-agenda, desempenho-unidade, ia-gemini, arvore-menus,
    // controle-acessos e plano-estrategico. O teste de paridade
    // (src/__tests__/api-gate-parity.test.ts) trava essa igualdade.
    const MODULO_TELA = new Map([
      ['dashboard-executivo', 'dashboard'],
      ['financeiro-contabil', 'financeiro'],
      ['desempenho-unidade', 'desempenho'],
      ['documentos-importacoes', 'documentos'],
      ['tarefas-agenda', 'tarefas'],
      ['atas-reunioes', 'atas'],
      ['ia-gemini', 'ia'],
      ['arvore-menus', 'menus'],
      ['controle-acessos', 'acessos'],
      ['plano-estrategico', 'plano-estrategico'],
    ])
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    if (MODULO_TELA.has(modulo)) return MODULO_TELA.get(modulo)
    if (MODULOS_COM_MATRIZ.has(modulo)) return modulo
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
    // 23/12/2026 — ABA REVOGADA REVOGA O MODULO.
    // Ata FORMAL (`atas`) e a aba "Aba Atas" dentro da tela Documentos. A
    // matriz ja gravava `aba_atas:off` em permissoes.botoes.documentos, mas
    // ninguem lia. Agora desmarcar a aba tira tambem o acesso a colecao.
    if (
      m === 'atas' &&
      Array.isArray(b['documentos']) &&
      b['documentos'].indexOf('aba_atas:off') >= 0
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
  if (!ok) throw new ForbiddenError('Sem permissao para ver este registro.')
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
    alvaras: ['documentos-importacoes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes'],
    atas_reunioes: ['atas-reunioes'],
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
    // 23/12/2026 — UNIFICADA: as cinco cópias usam exatamente esta
    // implementação. Antes, a cópia do LIST resolvia 10 módulos e as de
    // view/create/update/delete resolviam 2, o que fazia a API responder 403
    // sempre para grupo não-Admin em documentos-importacoes, atas-reunioes,
    // tarefas-agenda, desempenho-unidade, ia-gemini, arvore-menus,
    // controle-acessos e plano-estrategico. O teste de paridade
    // (src/__tests__/api-gate-parity.test.ts) trava essa igualdade.
    const MODULO_TELA = new Map([
      ['dashboard-executivo', 'dashboard'],
      ['financeiro-contabil', 'financeiro'],
      ['desempenho-unidade', 'desempenho'],
      ['documentos-importacoes', 'documentos'],
      ['tarefas-agenda', 'tarefas'],
      ['atas-reunioes', 'atas'],
      ['ia-gemini', 'ia'],
      ['arvore-menus', 'menus'],
      ['controle-acessos', 'acessos'],
      ['plano-estrategico', 'plano-estrategico'],
    ])
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    if (MODULO_TELA.has(modulo)) return MODULO_TELA.get(modulo)
    if (MODULOS_COM_MATRIZ.has(modulo)) return modulo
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
    // 23/12/2026 — ABA REVOGADA REVOGA O MODULO.
    // Ata FORMAL (`atas`) e a aba "Aba Atas" dentro da tela Documentos.
    if (
      m === 'atas' &&
      Array.isArray(b['documentos']) &&
      b['documentos'].indexOf('aba_atas:off') >= 0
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
    alvaras: ['documentos-importacoes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes'],
    atas_reunioes: ['atas-reunioes'],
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
    // 23/12/2026 — UNIFICADA: as cinco cópias usam exatamente esta
    // implementação. Antes, a cópia do LIST resolvia 10 módulos e as de
    // view/create/update/delete resolviam 2, o que fazia a API responder 403
    // sempre para grupo não-Admin em documentos-importacoes, atas-reunioes,
    // tarefas-agenda, desempenho-unidade, ia-gemini, arvore-menus,
    // controle-acessos e plano-estrategico. O teste de paridade
    // (src/__tests__/api-gate-parity.test.ts) trava essa igualdade.
    const MODULO_TELA = new Map([
      ['dashboard-executivo', 'dashboard'],
      ['financeiro-contabil', 'financeiro'],
      ['desempenho-unidade', 'desempenho'],
      ['documentos-importacoes', 'documentos'],
      ['tarefas-agenda', 'tarefas'],
      ['atas-reunioes', 'atas'],
      ['ia-gemini', 'ia'],
      ['arvore-menus', 'menus'],
      ['controle-acessos', 'acessos'],
      ['plano-estrategico', 'plano-estrategico'],
    ])
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    if (MODULO_TELA.has(modulo)) return MODULO_TELA.get(modulo)
    if (MODULOS_COM_MATRIZ.has(modulo)) return modulo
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
      return !!(ent && (ent['editar'] === true || ent['criar'] === true || ent['ver'] === true))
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
    // 23/12/2026 — ABA REVOGADA REVOGA O MODULO.
    // Ata FORMAL (`atas`) e a aba "Aba Atas" dentro da tela Documentos.
    if (
      m === 'atas' &&
      Array.isArray(b['documentos']) &&
      b['documentos'].indexOf('aba_atas:off') >= 0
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
    alvaras: ['documentos-importacoes'],
    convencoes: ['documentos-importacoes'],
    seguros: ['documentos-importacoes'],
    processos_juridicos: ['documentos-importacoes'],
    audiencias: ['documentos-importacoes'],
    documentos: ['documentos-importacoes', 'financeiro-contabil'],
    atas: ['documentos-importacoes'],
    atas_reunioes: ['atas-reunioes'],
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
    // 23/12/2026 — UNIFICADA: as cinco cópias usam exatamente esta
    // implementação. Antes, a cópia do LIST resolvia 10 módulos e as de
    // view/create/update/delete resolviam 2, o que fazia a API responder 403
    // sempre para grupo não-Admin em documentos-importacoes, atas-reunioes,
    // tarefas-agenda, desempenho-unidade, ia-gemini, arvore-menus,
    // controle-acessos e plano-estrategico. O teste de paridade
    // (src/__tests__/api-gate-parity.test.ts) trava essa igualdade.
    const MODULO_TELA = new Map([
      ['dashboard-executivo', 'dashboard'],
      ['financeiro-contabil', 'financeiro'],
      ['desempenho-unidade', 'desempenho'],
      ['documentos-importacoes', 'documentos'],
      ['tarefas-agenda', 'tarefas'],
      ['atas-reunioes', 'atas'],
      ['ia-gemini', 'ia'],
      ['arvore-menus', 'menus'],
      ['controle-acessos', 'acessos'],
      ['plano-estrategico', 'plano-estrategico'],
    ])
    const MODULOS_COM_MATRIZ = new Map([
      ['dashboard', 1],
      ['financeiro', 1],
      ['financeiro_real', 1],
      ['desempenho', 1],
      ['indicadores', 1],
      ['documentos', 1],
      ['tarefas', 1],
      ['projetos', 1],
      ['atas', 1],
      ['emails', 1],
      ['contratos', 1],
      ['power-bi', 1],
      ['ia', 1],
      ['menus', 1],
      ['acessos', 1],
      ['cotacoes', 1],
      ['plano-estrategico', 1],
    ])
    if (MODULO_TELA.has(modulo)) return MODULO_TELA.get(modulo)
    if (MODULOS_COM_MATRIZ.has(modulo)) return modulo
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
    // 23/12/2026 — ABA REVOGADA REVOGA O MODULO.
    // Ata FORMAL (`atas`) e a aba "Aba Atas" dentro da tela Documentos.
    if (
      m === 'atas' &&
      Array.isArray(b['documentos']) &&
      b['documentos'].indexOf('aba_atas:off') >= 0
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
