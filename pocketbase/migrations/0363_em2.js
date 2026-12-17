/// <reference path="../pb_data/types.d.ts" />
/**
 * A CAUSA DO ALERTA FALSO — o campo `enviado_em` existe e tem valor?
 * A regra dos 24h conta `status="enviado" && enviado_em >= 24h`. Os 310
 * registros estao 'enviado', mas 0 apareceram nas 24h. Se `enviado_em` estiver
 * VAZIO, a regra nunca ve envio e alerta para sempre.
 */
migrate(
  function (app) {
    const out = { campos: [], amostra: [] }
    try {
      const c = app.findCollectionByNameOrId('emails_fila')
      out.campos = c.fields.map(function (f) {
        return f.name
      })
    } catch (e) {
      out.erro = String(e).slice(0, 70)
    }
    try {
      const lote = app.findRecordsByFilter('emails_fila', 'status = "enviado"', '-created', 5, 0)
      for (const r of lote || []) {
        out.amostra.push({
          created: String(r.getString('created')),
          enviado_em: String(r.getString('enviado_em') || 'VAZIO'),
          status: String(r.getString('status')),
        })
      }
    } catch (e) {
      out.amostraErro = String(e).slice(0, 70)
    }
    throw new Error('K::' + JSON.stringify(out))
  },
  function (app) {},
)
