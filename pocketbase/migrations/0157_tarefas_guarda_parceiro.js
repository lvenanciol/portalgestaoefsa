/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TAREFAS · FURO DE ACESSO — GUARDA DE PARCEIRO (03/12/2026)
//
// DEFEITO MEDIDO (não é teórico)
// ------------------------------
// Usuário do grupo RH, SEM parceiro vinculado e SEM ser responsável:
//
//     lista de tarefas ................ 200 · viu 67 das 93
//     READ de tarefa de outra pessoa ... 200
//     UPDATE da mesma tarefa ........... 200   ← podia EDITAR
//
// CAUSA
// -----
// A regra usava:
//
//     parceiros != null && parceiros != "" &&
//     parceiros ~ @request.auth.parceiro_id
//
// O operador `~` é LIKE. Quando `@request.auth.parceiro_id` é VAZIO — o caso
// de todo usuário que não é parceiro — a expressão vira `parceiros LIKE '%%'`,
// que casa com QUALQUER tarefa com o campo preenchido. Protegi o lado da
// TAREFA (`parceiros != ""`) e esqueci o lado do USUÁRIO.
//
// Provado com filtro direto no banco:
//     parceiros ~ ""                → 67 tarefas
//     parceiros ~ "<id real>"       → 11 tarefas
//
// CORREÇÃO
// --------
// Acrescenta a guarda espelhada `@request.auth.parceiro_id != ""` antes do
// LIKE. Sem parceiro no usuário, o critério nem é avaliado.
//
// A mesma expressão vale para `tarefas` e `tarefas_chat` (esta com o prefixo
// `tarefa.`), para não voltarem a divergir — foi o que já aconteceu duas vezes.
//
// DESEMPENHO/ESTABILIDADE: aplicada por migration, não por hook de boot. Os
// hooks de inicialização deste runtime não estão sendo executados no restart
// (o arquivo `regras_tarefas.js` foi publicado e a regra NÃO mudou), então a
// garantia vem da migration, que roda de forma determinística.
// ============================================================================

migrate(
  (app) => {
    // id do grupo Admin pelo nome (não fixo no arquivo)
    let gid = ''
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
      if (g) gid = String(g.id)
    } catch (_) {
      try {
        const todos = app.findRecordsByFilter('grupos_permissao', 'id != ""', '', 200, 0)
        for (const x of todos) {
          if (
            String(x.getString('nome') || '')
              .trim()
              .toLowerCase() === 'admin'
          ) {
            gid = String(x.id)
            break
          }
        }
      } catch (_) {}
    }
    const admin = gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false'

    /** prefixo '' → a própria linha; prefixo 'tarefa' → via relação */
    const regra = function (prefixo) {
      const p = prefixo ? prefixo + '.' : ''
      const exig = prefixo ? 'tarefa != "" && ' : ''
      const parceiro =
        '@request.auth.parceiro_id != "" && ' +
        p +
        'parceiros != null && ' +
        p +
        'parceiros != "" && ' +
        p +
        'parceiros ~ @request.auth.parceiro_id'
      return (
        '@request.auth.id != "" && ' +
        exig +
        '(' +
        p +
        'responsaveis_ids.id ?= @request.auth.id || ' +
        p +
        'criado_por = @request.auth.email || (' +
        parceiro +
        ') || ' +
        admin +
        ')'
      )
    }

    // ---- tarefas: as 5 regras ----
    try {
      const t = app.findCollectionByNameOrId('tarefas')
      const r = regra('')
      t.listRule = r
      t.viewRule = r
      t.createRule = r
      t.updateRule = r
      t.deleteRule = r
      app.save(t)
    } catch (err) {
      console.log('[0157 tarefas] ' + String(err).slice(0, 200))
    }

    // ---- tarefas_chat: as 5 regras, mesmo critério ----
    try {
      const c = app.findCollectionByNameOrId('tarefas_chat')
      const r = regra('tarefa')
      c.listRule = r
      c.viewRule = r
      c.createRule = r
      c.updateRule = r
      c.deleteRule = r
      app.save(c)
    } catch (err) {
      console.log('[0157 chat] ' + String(err).slice(0, 200))
    }
  },
  (app) => {
    // rollback: volta ao critério sem a guarda (regra anterior à correção)
    let gid = ''
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
      if (g) gid = String(g.id)
    } catch (_) {}
    const admin = gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false'
    const antiga = function (prefixo) {
      const p = prefixo ? prefixo + '.' : ''
      const exig = prefixo ? 'tarefa != "" && ' : ''
      return (
        '@request.auth.id != "" && ' +
        exig +
        '(' +
        p +
        'responsaveis_ids.id ?= @request.auth.id || ' +
        p +
        'criado_por = @request.auth.email || (' +
        p +
        'parceiros != null && ' +
        p +
        'parceiros != "" && ' +
        p +
        'parceiros ~ @request.auth.parceiro_id) || ' +
        admin +
        ')'
      )
    }
    try {
      const t = app.findCollectionByNameOrId('tarefas')
      t.listRule = antiga('')
      t.viewRule = antiga('')
      t.updateRule = antiga('')
      t.deleteRule = antiga('')
      t.createRule = "@request.auth.id != ''"
      app.save(t)
    } catch (_) {}
    try {
      const c = app.findCollectionByNameOrId('tarefas_chat')
      c.listRule = antiga('tarefa')
      c.viewRule = antiga('tarefa')
      c.createRule = antiga('tarefa')
      c.updateRule = antiga('tarefa')
      c.deleteRule = antiga('tarefa')
      app.save(c)
    } catch (_) {}
  },
)
