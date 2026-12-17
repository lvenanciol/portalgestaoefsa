/// <reference path="../pb_data/types.d.ts" />
/** A tabela estoque_periodo tem indice? Quantas linhas? Só leitura. */
migrate(
  function (app) {
    const out = {}
    try {
      const c = app.findCollectionByNameOrId('casafruti_estoque_periodo')
      out.indices = c.indexes || []
      out.campos = c.fields.map(function (f) {
        return f.name
      })
    } catch (e) {
      out.erro = String(e).slice(0, 60)
    }
    try {
      out.total = app.countRecords('casafruti_estoque_periodo')
    } catch (_) {}
    try {
      const c2 = app.findCollectionByNameOrId('casafruti_estoque_agregado')
      out.ag_indices = c2.indexes || []
    } catch (_) {}
    throw new Error('I::' + JSON.stringify(out))
  },
  function (app) {},
)
