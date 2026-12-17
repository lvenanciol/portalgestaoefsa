/// <reference path="../pb_data/types.d.ts" />
/**
 * QUAIS CAMPOS EXISTEM nas duas colecoes? Sem adivinhar nome.
 */
migrate(
  function (app) {
    const out = {}
    for (const nome of [
      'casafruti_produto_metricas',
      'casafruti_grupo_metricas',
      'casafruti_cmv_grupo',
    ]) {
      try {
        const c = app.findCollectionByNameOrId(nome)
        out[nome] = c.fields.map(function (f) {
          return f.name
        })
      } catch (e) {
        out[nome] = 'ausente'
      }
    }
    throw new Error('C::' + JSON.stringify(out))
  },
  function (app) {},
)
