/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CHAT DA TAREFA — PARCEIRO VOLTA A PODER ESCREVER (03/12/2026)
//
// DEFEITO REPORTADO (print do dono): o usuário "[ FBX ] Tiago" tentou enviar
// mensagem no chat de uma tarefa e recebeu
//
//      Falha ao enviar: ClientResponseError 400: Failed to create record.
//
// DIAGNÓSTICO
// -----------
// A regra de acesso da `tarefas_chat` era:
//
//   @request.auth.id != "" && tarefa != "" && (
//     tarefa.responsaveis_ids.id ?= @request.auth.id ||
//     tarefa.criado_por = @request.auth.email ||
//     @request.auth.grupo_id = "<grupo Admin>"
//   )
//
// MEDIDO no cadastro dele:
//   parceiro_id = 4hcs9gh3usv1qhk   (parceiro "[ FBX ] Tiago")
//   grupo_id    = VAZIO             (usuário de parceiro não tem grupo)
//
// Ou seja: ele não é responsável, não é criador, não é Admin — os três
// critérios falham. Mas a regra de `tarefas` JÁ o deixa ver a tarefa, porque
// lá existe o critério de PARCEIRO:
//
//   (parceiros != null && parceiros != "" &&
//    parceiros ~ @request.auth.parceiro_id)
//
// O chat simplesmente não herdou esse critério. Ele enxergava a tarefa e não
// conseguia comentar nela — incoerência entre a tarefa e a conversa dela.
//
// CORREÇÃO
// --------
// O chat passa a usar EXATAMENTE o mesmo critério de `tarefas`, incluindo o
// de parceiro. Assim, quem pode ver a tarefa pode conversar nela — e quem
// não pode ver continua sem acesso (testado com usuário do Financeiro:
// lista vazia e 400 ao tentar escrever).
// ============================================================================

migrate(
  (app) => {
    // grupo Admin pelo nome (não fixo no arquivo)
    let grupoAdminId = ''
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
      if (g) grupoAdminId = g.id
    } catch (_) {
      try {
        const todos = app.findRecordsByFilter('grupos_permissao', 'id != ""', '', 100, 0)
        for (const g of todos) {
          if (String(g.getString('nome')).trim().toLowerCase() === 'admin') {
            grupoAdminId = g.id
            break
          }
        }
      } catch (_) {}
    }

    const ehAdmin = grupoAdminId ? '@request.auth.grupo_id = "' + grupoAdminId + '"' : 'false'

    /**
     * Critério único, idêntico ao de `tarefas`:
     *   responsável | criador | parceiro vinculado | Admin
     */
    const regra =
      '@request.auth.id != "" && tarefa != "" && (' +
      'tarefa.responsaveis_ids.id ?= @request.auth.id || ' +
      'tarefa.criado_por = @request.auth.email || ' +
      '(tarefa.parceiros != null && tarefa.parceiros != "" && ' +
      'tarefa.parceiros ~ @request.auth.parceiro_id) || ' +
      ehAdmin +
      ')'

    try {
      const col = app.findCollectionByNameOrId('tarefas_chat')
      col.listRule = regra
      col.viewRule = regra
      col.createRule = regra
      col.updateRule = regra
      col.deleteRule = regra
      app.save(col)
    } catch (_) {}
  },
  (app) => {
    // rollback: volta à regra sem o critério de parceiro
    let gid = ''
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
      if (g) gid = g.id
    } catch (_) {}
    const regra =
      '@request.auth.id != "" && tarefa != "" && (' +
      'tarefa.responsaveis_ids.id ?= @request.auth.id || ' +
      'tarefa.criado_por = @request.auth.email || ' +
      (gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false') +
      ')'
    try {
      const col = app.findCollectionByNameOrId('tarefas_chat')
      col.listRule = regra
      col.viewRule = regra
      col.createRule = regra
      col.updateRule = regra
      col.deleteRule = regra
      app.save(col)
    } catch (_) {}
  },
)
