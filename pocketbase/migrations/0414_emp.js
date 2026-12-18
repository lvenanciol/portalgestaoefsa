/// <reference path="../pb_data/types.d.ts" />
/** SONDA: a base local tem cupons do ano anterior? SO MEDICAO. */
migrate(
  function (app) {
    const out = {}
    try {
      const col = app.findCollectionByNameOrId('casafruti_grupo_metricas')
      out.campos = col.fields.map(function (f) {
        return f.name
      })
    } catch (e) {
      throw new Error('CAMPOS::' + String(e))
    }
    throw new Error('CAMPOS::' + JSON.stringify(out.campos))
  },
  function (app) {},
)
