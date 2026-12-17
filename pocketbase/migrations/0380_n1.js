/// <reference path="../pb_data/types.d.ts" />
/**
 * GRADE9 — a grade de LOJAS le qual colecao e qual nivel?
 * Meço fat_aa por nivel em 202611 e 202612, e o cmv_grupo de nivel 1.
 */
migrate(
  function (app) {
    const out = {}
    for (const per of ['202612', '202611']) {
      const porNivel = {}
      try {
        const lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "'",
          'codemp',
          2000,
          0,
        )
        for (const r of lote || []) {
          const nv = String(r.getInt('nivel'))
          if (!porNivel[nv]) porNivel[nv] = { n: 0, soma_aa: 0, soma_mes: 0 }
          porNivel[nv].n++
          porNivel[nv].soma_aa += Number(r.getFloat('fat_aa')) || 0
          porNivel[nv].soma_mes += Number(r.getFloat('fat_mes')) || 0
        }
      } catch (_) {}
      for (const k of Object.keys(porNivel)) {
        porNivel[k].soma_aa = Math.round(porNivel[k].soma_aa * 100) / 100
        porNivel[k].soma_mes = Math.round(porNivel[k].soma_mes * 100) / 100
      }
      out[per] = porNivel
    }
    /* amostra de nivel 1 em 202612, por loja */
    try {
      const a = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202612' && nivel = 1",
        'codemp',
        30,
        0,
      )
      out.amostra_n1_dez = (a || []).map(function (r) {
        return {
          emp: r.getInt('codemp'),
          grupo: String(r.getString('grupo')).slice(0, 18),
          mes: Math.round((Number(r.getFloat('fat_mes')) || 0) * 100) / 100,
          aa: Math.round((Number(r.getFloat('fat_aa')) || 0) * 100) / 100,
        }
      })
    } catch (_) {}
    throw new Error('N::' + JSON.stringify(out))
  },
  function (app) {},
)
