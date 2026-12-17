/// <reference path="../pb_data/types.d.ts" />
/** Estado do resumo de inventario por loja. Só leitura. */
migrate(
  function (app) {
    const agora = new Date()
    const per = String(agora.getFullYear()) + String(agora.getMonth() + 1).padStart(2, '0')
    const out = { per: per, lojas: {} }
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      try {
        const rec = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.lojas[emp] = {
          v: Math.round((Number(rec.getFloat('valor')) || 0) * 100) / 100,
          i: rec.getInt('itens') || 0,
        }
      } catch (_) {
        out.lojas[emp] = null
      }
    }
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
