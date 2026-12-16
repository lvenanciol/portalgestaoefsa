/// <reference path="../pb_data/types.d.ts" />
/** SONDA 22 — cusmed diverge de cussemicm? Só leitura. */
migrate(
  function (app) {
    const out = { amostras: [], iguais: 0, diferentes: 0, maior: 0, menor: 0 }
    try {
      /* varre 6 páginas de 500 em empresas diferentes */
      for (const emp of [1, 3, 12, 13]) {
        let pg = 0
        let ig = 0
        let df = 0
        let ex = []
        while (pg < 4) {
          const lote = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp + ' && cussemicm > 0 && cusmed > 0',
            '-data_ref',
            500,
            pg * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const a = Number(r.getFloat('cussemicm')) || 0
            const b = Number(r.getFloat('cusmed')) || 0
            if (Math.abs(a - b) < 0.0001) ig++
            else {
              df++
              if (ex.length < 3)
                ex.push({
                  p: r.getInt('codprod'),
                  d: r.getString('data_ref'),
                  sem: Math.round(a * 10000) / 10000,
                  med: Math.round(b * 10000) / 10000,
                })
            }
          }
          if (lote.length < 500) break
          pg++
        }
        out.amostras.push({ emp: emp, iguais: ig, diferentes: df, exemplos: ex })
        out.iguais += ig
        out.diferentes += df
      }
    } catch (e) {
      out.erro = String(e).slice(0, 60)
    }
    throw new Error('S22::' + JSON.stringify(out))
  },
  function (app) {},
)
