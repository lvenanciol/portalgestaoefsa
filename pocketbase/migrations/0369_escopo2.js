/// <reference path="../pb_data/types.d.ts" />
/**
 * ESCOPO DO BACKFILL — conta por competencia, sem varrer a tabela.
 *
 * A varredura anterior parou cedo porque ordenei por `periodo` e o pior caso
 * (40000) encheu a pagina. Aqui conto por competencia especifica, usando o
 * indice (periodo, codemp).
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
        out.comps[per] = app.countRecords('casafruti_estoque_periodo', "periodo = '" + per + "'")
      } catch (_) {
        out.comps[per] = 'erro'
      }
    }
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
