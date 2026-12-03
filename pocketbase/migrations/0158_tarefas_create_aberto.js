/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TAREFAS · CRIAÇÃO ABERTA PARA AUTENTICADO (03/12/2026)
//
// DECISÃO DO DONO: opção A — "qualquer usuário autenticado pode criar tarefa;
// a restrição vale para ver/editar/apagar depois".
//
// POR QUE VOLTO O CREATE PARA ABERTO
// ----------------------------------
// A migration 0157 alinhou as CINCO regras de `tarefas` ao mesmo critério
// (responsável | parceiro | criador | Admin). Isso está certo para ler, editar
// e apagar — e foi o que fechou o furo do usuário sem vínculo.
//
// Mas em CRIAÇÃO o critério é impossível de satisfazer: no instante do INSERT
// o `responsaveis_ids` ainda está vazio, então ninguém é "responsável" daquilo
// que está criando. MEDIDO: o próprio responsável levou 400 ao criar tarefa.
//
// Portanto:
//   list / view / update / delete  → critério completo (0157 mantém)
//   create                          → @request.auth.id != '' (este arquivo)
//
// O `tarefas_chat` NÃO muda: comentar exige alcançar a tarefa pai, e isso já
// funciona (o responsável comenta na própria, o estranho recebe 400).
//
// A restrição real contra abuso fica no UPDATE/DELETE: quem criou uma tarefa
// pode abri-la, mas não pode mexer na de outro.
// ============================================================================

migrate(
  (app) => {
    try {
      const t = app.findCollectionByNameOrId('tarefas')
      /** só a criação fica aberta; as outras quatro seguem com o critério */
      t.createRule = "@request.auth.id != ''"
      app.save(t)
    } catch (err) {
      console.log('[0158] ' + String(err).slice(0, 200))
    }
  },
  (app) => {
    // rollback: volta o create ao critério completo (estado deixado pela 0157)
    try {
      let gid = ''
      try {
        const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
        if (g) gid = String(g.id)
      } catch (_) {}
      const admin = gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false'
      const r =
        '@request.auth.id != "" && (' +
        'responsaveis_ids.id ?= @request.auth.id || ' +
        'criado_por = @request.auth.email || ' +
        '(@request.auth.parceiro_id != "" && parceiros != null && ' +
        'parceiros != "" && parceiros ~ @request.auth.parceiro_id) || ' +
        admin +
        ')'
      const t = app.findCollectionByNameOrId('tarefas')
      t.createRule = r
      app.save(t)
    } catch (_) {}
  },
)
