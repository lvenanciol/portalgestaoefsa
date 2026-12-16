/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 31 — mapa de custo por PRODUTO (imune ao teto de pagina).
 * findFirstRecordByFilter com ordenacao -data_ref devolve o registro mais
 * recente ate a data: o mesmo criterio da funcao do ERP.
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'
    const cods = [20010679, 791, 344, 327, 11945, 20680, 20496, 202, 333]

    const mapa = {}
    let achados = 0
    let ms = 0
    try {
      const t = new Date().getTime()
      for (const c of cods) {
        try {
          const r = app.findFirstRecordByFilter(
            'casafruti_custo',
            'codprod = ' + c + ' && codemp = ' + EMP + " && data_ref <= '" + DT + "'",
            '-data_ref',
          )
          if (r) {
            mapa[String(c)] = Number(r.getFloat('cussemicm')) || 0
            achados++
          }
        } catch (_) {}
      }
      ms = new Date().getTime() - t
      out.busca = { ok: true, ms: ms, achados: achados, de: cods.length }
    } catch (e) {
      out.busca = { erro: String(e).slice(0, 100) }
    }

    const esperado = {
      20010679: 894.839,
      344: 74.0102,
      327: 40.5457,
      791: 8.2934,
      11945: 17.3494,
      20680: 9.2832,
      20496: 100.3623,
      202: 10.6024,
      333: 42.5408,
    }
    const comp = []
    for (const c of cods) {
      const v = mapa[String(c)]
      const e = esperado[c]
      comp.push({
        cod: c,
        base: v === undefined ? null : Math.round(v * 10000) / 10000,
        inv: e,
        igual: v !== undefined && e !== undefined && Math.abs(v - e) < 0.01,
      })
    }
    out.iguais = comp.filter(function (x) {
      return x.igual
    }).length
    out.total = comp.length
    out.naoBate = comp.filter(function (x) {
      return !x.igual
    })

    throw new Error('S31::' + JSON.stringify(out))
  },
  function (app) {},
)
