/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA — AS QUATRO LOJAS SEM CUSTO ESTÃO MESMO ERRADAS NA TELA?
 * ===============================================================
 * Hipótese: empresas 10, 12, 13 e 14 não têm NENHUMA linha em
 * `casafruti_custo`, então o custo delas em produto_metricas é ~zero e o
 * % CMV sai errado.
 *
 * Esta sonda mede, para 202612, por empresa:
 *   · quantas linhas de produto_metricas
 *   · faturamento e custo somados
 *   · o % CMV resultante
 * Se o custo for ~0 com faturamento alto, a hipótese está provada.
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const acc = {}
    let pg = 0
    while (pg < 40) {
      const lote = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612'",
        'id',
        1000,
        pg * 1000,
      )
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ce = String(x.getInt('codemp'))
        if (!acc[ce]) acc[ce] = { n: 0, fat: 0, custo: 0 }
        acc[ce].n++
        acc[ce].fat += Number(x.getFloat('fat')) || 0
        acc[ce].custo += Number(x.getFloat('custo')) || 0
      }
      if (lote.length < 1000) break
      pg++
    }

    const resumo = []
    const ks = Object.keys(acc).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of ks) {
      const z = acc[k]
      const fat = Math.round(z.fat * 100) / 100
      const cus = Math.round(z.custo * 100) / 100
      resumo.push({
        emp: Number(k),
        n: z.n,
        fat: fat,
        custo: cus,
        pct: fat > 0 ? Math.round((cus / fat) * 10000) / 100 : null,
        /* marca as que devem estar com custo furado */
        suspeita: fat > 1000 && cus / (fat || 1) < 0.05 ? 'SIM' : '',
      })
    }

    throw new Error('CMV_POR_LOJA::' + JSON.stringify({ por_empresa: resumo }))
  },
  function (app) {},
)
