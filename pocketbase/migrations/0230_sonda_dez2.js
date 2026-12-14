/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 2 — AS LOJAS DEFASADAS JÁ FORAM RECARREGADAS? (14/12/2026)
 * ================================================================
 * Lê `updated` por loja em dez/2026. Se as lojas 7,8,9,10,12,13,14 passaram de
 * 06/12 para hoje, a carga rodou. Não altera nada.
 */
migrate(
  function (app) {
    const out = {}
    const porEmp = {}
    try {
      let pag = 0
      while (pag < 80) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612'",
          'id',
          1000,
          pag * 1000,
        )
        if (!lote || !lote.length) break
        for (const x of lote) {
          const ce = String(x.getInt('codemp'))
          if (!porEmp[ce]) porEmp[ce] = { fat: 0, custo: 0, ultima: '', n: 0 }
          porEmp[ce].n++
          porEmp[ce].fat += Number(x.getFloat('fat')) || 0
          porEmp[ce].custo += Number(x.getFloat('custo')) || 0
          const up = String(x.getString('updated') || '')
          if (up > porEmp[ce].ultima) porEmp[ce].ultima = up.slice(0, 16)
        }
        if (lote.length < 1000) break
        pag++
      }
      let cT = 0
      let fT = 0
      for (const k in porEmp) {
        cT += porEmp[k].custo
        fT += porEmp[k].fat
        out[k] = {
          fat: Math.round(porEmp[k].fat),
          custo: Math.round(porEmp[k].custo),
          upd: porEmp[k].ultima,
        }
      }
      out.TOTAL = {
        fat: Math.round(fT),
        custo: Math.round(cT),
        pct: fT ? Math.round((cT / fT) * 10000) / 100 : null,
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    throw new Error('SONDA_DEZ2::' + JSON.stringify(out))
  },
  function (app) {},
)
