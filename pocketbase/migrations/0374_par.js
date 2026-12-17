/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DO BACKFILL — paridade agregado x detalhe nas 3 competencias.
 * Se max_dif = 0, o resumo mostra o mesmo numero do rodape do detalhe.
 */
migrate(
  function (app) {
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const out = { comps: {}, max_dif_global: 0, n_agregado: 0 }
    for (const per of ['202610', '202512', '202511']) {
      const det = {}
      let maxDif = 0
      let totalAg = 0
      let totalDet = 0
      for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]) {
        let agV = null
        try {
          const ag = app.findFirstRecordByFilter(
            'casafruti_estoque_agregado',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
          )
          agV = r2(ag.getFloat('valor'))
        } catch (_) {}
        let soma = 0
        let pg = 0
        while (pg < 12) {
          let lote = []
          try {
            lote = app.findRecordsByFilter(
              'casafruti_estoque_periodo',
              "periodo = '" + per + "' && codemp = " + emp,
              'codprod',
              1000,
              pg * 1000,
            )
          } catch (_) {
            break
          }
          if (!lote || !lote.length) break
          for (const r of lote) soma += Number(r.getFloat('valor')) || 0
          if (lote.length < 1000) break
          pg++
        }
        const detV = r2(soma)
        if (agV !== null) {
          const d = r2(agV - detV)
          if (Math.abs(d) > maxDif) maxDif = Math.abs(d)
          totalAg = r2(totalAg + agV)
        }
        totalDet = r2(totalDet + detV)
        if (agV !== null || detV !== 0) det[emp] = { ag: agV, det: detV }
      }
      out.comps[per] = {
        lojas: Object.keys(det).length,
        max_dif: maxDif,
        total_ag: totalAg,
        total_det: totalDet,
      }
      if (maxDif > out.max_dif_global) out.max_dif_global = maxDif
    }
    try {
      out.n_agregado = app.countRecords('casafruti_estoque_agregado')
    } catch (_) {}
    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
