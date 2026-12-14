/// <reference path="../pb_data/types.d.ts" />
/** PROVA — a loja 8 melhorou com a recarga? Temporária. */
migrate(
  function (app) {
    const out = []
    for (const emp of [8, 9, 10, 13, 14]) {
      let pg = 0
      let produtos = 0
      let comCusto = 0
      let fat = 0
      let custo = 0
      let ultima = ''
      while (pg < 12) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202612' && codemp = " + emp,
            'id',
            1000,
            pg * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const x of lote) {
          produtos++
          const c = Number(x.getFloat('custo')) || 0
          if (c > 0.01) comCusto++
          fat += Number(x.getFloat('fat')) || 0
          custo += c
          const u = String(x.getString('updated') || '')
          if (u > ultima) ultima = u
        }
        if (lote.length < 1000) break
        pg++
      }
      out.push({
        emp: emp,
        pct_com_custo: produtos ? Math.round((comCusto / produtos) * 10000) / 100 : null,
        pct_cmv: fat ? Math.round((custo / fat) * 10000) / 100 : null,
        atualizado: ultima.slice(0, 10),
      })
    }
    throw new Error('EMP8::' + JSON.stringify(out))
  },
  function (app) {},
)
