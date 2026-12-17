/// <reference path="../pb_data/types.d.ts" />
/**
 * ESCOPO REAL DO BACKFILL — quantas competencias tem linhas de
 * estoque_periodo, e quantas, antes de 202612.
 */
migrate(
  function (app) {
    const out = { comps: {}, n_agregado: 0 }
    try {
      out.n_agregado = app.countRecords('casafruti_estoque_agregado')
    } catch (_) {}
    /* quais periodos existem? varre em blocos e conta linhas por periodo */
    const vistos = {}
    let pg = 0
    while (pg < 40) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('casafruti_estoque_periodo', '', 'periodo', 1000, pg * 1000)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const p = String(r.getString('periodo') || '')
        vistos[p] = (vistos[p] || 0) + 1
      }
      if (lote.length < 1000) break
      pg++
    }
    /* congela: só os periodos com > 100 linhas (uma competencia real) */
    for (const k of Object.keys(vistos)) {
      if (vistos[k] > 100) out.comps[k] = vistos[k]
    }
    out.n_periodos_reais = Object.keys(out.comps).length
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
