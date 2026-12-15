/// <reference path="../pb_data/types.d.ts" />
/** PROVA — a loja 1 tem qtd depois da recarga? Temporária. */
migrate(
  function (app) {
    const out = {}
    let pg = 0
    let n = 0
    let comQtd = 0
    let soma = 0
    let fat = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612' && codemp = 1",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const f = Number(x.getFloat('fat')) || 0
        if (!(f > 0)) continue
        n++
        fat += f
        const q = Number(x.getFloat('qtd')) || 0
        soma += q
        if (q > 0) comQtd++
      }
      if (lote.length < 1000) break
      pg++
    }
    out.emp1 = {
      produtos: n,
      com_qtd: comQtd,
      soma_qtd: Math.round(soma * 100) / 100,
      fat: Math.round(fat * 100) / 100,
      venda_media: soma ? Math.round((fat / soma) * 100) / 100 : null,
    }
    throw new Error('QTD1::' + JSON.stringify(out))
  },
  function (app) {},
)
