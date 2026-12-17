/// <reference path="../pb_data/types.d.ts" />
/**
 * ESCOPO DO BACKFILL — por competencia, com findRecordsByFilter (que aceita
 * filtro de verdade; `countRecords` com filtro nao funciona nesta versao).
 * Conta so o total e as lojas distintas.
 */
migrate(
  function (app) {
    const out = { comps: {} }
    const comps = [
      '202512',
      '202511',
      '202510',
      '202509',
      '202508',
      '202507',
      '202506',
      '202505',
      '202504',
      '202503',
      '202502',
      '202501',
      '202412',
      '202411',
      '202611',
      '202610',
      '202609',
    ]
    for (const per of comps) {
      try {
        const r = app.findRecordsByFilter(
          'casafruti_estoque_periodo',
          "periodo = '" + per + "'",
          'codprod',
          400,
          0,
        )
        const lojas = {}
        for (const rec of r || []) lojas[String(rec.getInt('codemp'))] = 1
        out.comps[per] = { n: (r || []).length, lojas: Object.keys(lojas).length }
      } catch (e) {
        out.comps[per] = 'erro ' + String(e).slice(0, 30)
      }
    }
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
