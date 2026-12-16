/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 34 — montar o mapa de custo com findRecordsByFilter paginado,
 * que e o caminho que funciona neste PocketBase (newQuery().all() lanca).
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    let ms = 0
    let linhas = 0
    const mapa = {}
    try {
      const t = new Date().getTime()
      let pg = 0
      while (pg < 40) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + EMP + " && data_ref <= '" + DT + "'",
            'codprod, -data_ref',
            1000,
            pg * 1000,
          )
        } catch (e) {
          out.erroLote = String(e).slice(0, 70)
          break
        }
        if (!lote || !lote.length) break
        linhas += lote.length
        for (const r of lote) {
          const k = String(r.getInt('codprod'))
          if (mapa[k] === undefined) mapa[k] = Number(r.getFloat('cussemicm')) || 0
        }
        if (lote.length < 1000) break
        pg++
      }
      ms = new Date().getTime() - t
    } catch (e) {
      out.erro = String(e).slice(0, 80)
    }
    out.local = { ms: ms, linhas: linhas, produtos: Object.keys(mapa).length }

    /* confere contra os 9 produtos conhecidos */
    const esperado = { 20010679: 894.839, 791: 8.2934, 344: 74.0102, 327: 40.5457 }
    const comp = []
    for (const k of Object.keys(esperado)) {
      const v = mapa[k]
      comp.push({
        cod: Number(k),
        base: v === undefined ? null : Math.round(v * 10000) / 10000,
        esp: esperado[k],
        igual: v !== undefined && Math.abs(v - esperado[k]) < 0.01,
      })
    }
    out.conferencia = comp

    throw new Error('S34::' + JSON.stringify(out))
  },
  function (app) {},
)
