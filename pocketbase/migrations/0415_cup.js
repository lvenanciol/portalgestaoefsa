/// <reference path="../pb_data/types.d.ts" />
/** SONDA: quanto a base local tem de cup_aa em 202612. SO MEDICAO. */
migrate(
  function (app) {
    const out = { por_loja: [], total: 0, n_pai: 0 }
    let pg = 0
    while (pg < 12) {
      const lote = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202612' && nivel = 'pai'",
        'codemp',
        500,
        pg * 500,
      )
      if (!lote || !lote.length) break
      for (let i = 0; i < lote.length; i++) {
        const ce = String(lote[i].getInt('codemp'))
        const c = Number(lote[i].getFloat('cup_aa')) || 0
        const f = Number(lote[i].getFloat('fat_aa')) || 0
        out.n_pai++
        if (c > 0 || f > 0) {
          out.total += c
          out.por_loja.push({ ce: ce, cup_aa: c, fat_aa: f })
        }
      }
      if (lote.length < 500) break
      pg++
    }
    out.por_loja = out.por_loja.slice(0, 14)
    out.total = Math.round(out.total * 100) / 100
    throw new Error('CUP::' + JSON.stringify(out))
  },
  function (app) {},
)
