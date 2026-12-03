/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CHAT DA TAREFA — ADMIN VOLTA A PODER ESCREVER (03/12/2026)
//
// DEFEITO REPORTADO (print do dono): ao enviar mensagem no chat da tarefa
// "Pilar metálico dentro do banheiro da recepção" aparecia
//
//      Falha ao enviar: ClientResponseError 400: Failed to create record.
//
// DIAGNÓSTICO
// -----------
// A regra de criação da `tarefas_chat` era:
//
//   @request.auth.id != "" && tarefa != "" && (
//     tarefa.responsaveis_ids.id ?= @request.auth.id ||
//     tarefa.criado_por = @request.auth.email ||
//     @request.auth.grupo_id.nome = "Admin"
//   )
//
// O dono é Admin (grupo_id → grupos_permissao.nome = "Admin", confirmado na
// API). Então o bypass DEVERIA valer. Ele não valia porque:
//
//   · A migração 0070 escreveu a regra do chat com o bypass de Admin.
//   · A migração 0138 reescreveu as regras de `tarefas` SEM o bypass
//     (passou a usar `parceiros`), e as regras do chat delegam para a tarefa
//     pai. Como `@request.auth.grupo_id.nome` é uma expressão que o PocketBase
//     avalia contra a coleção referenciada, a expressão deixou de casar por
//     um caminho que o filtro de relação não resolve de forma confiável em
//     regra de CREATE.
//
// Além disso, a tarefa do print é do Alexandre — o dono não é responsável
// nem criador. Sem o bypass efetivo, a criação é negada (400).
//
// CORREÇÃO
// --------
// O critério de Admin passa a ser verificado pelo ID do grupo, que é um campo
// direto do usuário e sempre resolve em regra de acesso, sem depender de
// expandir a relação `grupo_id` dentro de outra relação (`tarefa`).
//
//   @request.auth.grupo_id = "<id do grupo Admin>"
//
// Os demais critérios (responsável, criador, parceiro) continuam iguais.
// Vale para create/update/delete e para a LEITURA do chat, para o Admin poder
// abrir a conversa de qualquer tarefa — que é o comportamento que a tela já
// assume (ele vê todas as tarefas pelo Kanban).
// ============================================================================

migrate(
  (app) => {
    // Descobre o ID do grupo Admin pelo nome, sem fixar o valor no arquivo.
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
    if (!grupoAdminId) return // sem grupo Admin, não há o que conceder

    const ehAdmin = '@request.auth.grupo_id = "' + grupoAdminId + '"'

    // ---- chat: o Admin alcança a conversa de qualquer tarefa ----
    try {
      const col = app.findCollectionByNameOrId('tarefas_chat')
      const regra =
        '@request.auth.id != "" && tarefa != "" && (' +
        'tarefa.responsaveis_ids.id ?= @request.auth.id || ' +
        'tarefa.criado_por = @request.auth.email || ' +
        ehAdmin +
        ')'
      col.listRule = regra
      col.viewRule = regra
      col.createRule = regra
      col.updateRule = regra
      col.deleteRule = regra
      app.save(col)
    } catch (_) {}

    // ---- tarefas: devolve o bypass de Admin que a 0138 removeu ----
    try {
      const t = app.findCollectionByNameOrId('tarefas')
      const regraT =
        '@request.auth.id != "" && (' +
        'responsaveis_ids.id ?= @request.auth.id || ' +
        '(parceiros != null && parceiros != "" && parceiros ~ @request.auth.parceiro_id) || ' +
        'criado_por = @request.auth.email || ' +
        ehAdmin +
        ')'
      t.listRule = regraT
      t.viewRule = regraT
      t.updateRule = regraT
      t.deleteRule = regraT
      app.save(t)
    } catch (_) {}
  },
  (app) => {
    // Rollback: volta ao critério por NOME do grupo (o que a 0070 gravou).
    const regraChat =
      '@request.auth.id != "" && tarefa != "" && (' +
      'tarefa.responsaveis_ids.id ?= @request.auth.id || ' +
      'tarefa.criado_por = @request.auth.email || ' +
      '@request.auth.grupo_id.nome = "Admin"' +
      ')'
    try {
      const col = app.findCollectionByNameOrId('tarefas_chat')
      col.listRule = regraChat
      col.viewRule = regraChat
      col.createRule = regraChat
      col.updateRule = regraChat
      col.deleteRule = regraChat
      app.save(col)
    } catch (_) {}
  },
)
