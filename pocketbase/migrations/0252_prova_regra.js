/// <reference path="../pb_data/types.d.ts" />
/** PROVA — a regra da coleção foi mesmo alterada? Temporária. */
migrate(
  function (app) {
    const c = app.findCollectionByNameOrId('grade_config_padrao')
    const g = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Admin'")

    const out = {
      admin_id: String(g.id).slice(-6),
      list: String(c.listRule || ''),
      view: String(c.viewRule || ''),
      create: String(c.createRule || ''),
      update: String(c.updateRule || ''),
      ainda_cita_email: String(c.createRule || '').indexOf('@') >= 0,
      cita_grupo_admin: String(c.createRule || '').indexOf(String(g.id)) >= 0,
    }

    throw new Error('REGRA_ATUAL::' + JSON.stringify(out))
  },
  function (app) {},
)
