/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const out = { agregado: [], resumo: [] }
    for (const per of ['202611', '202612', '202512']) {
      let n = 0
      const emps = []
      for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
        try {
          const r = $app.findFirstRecordByFilter(
            'casafruti_estoque_agregado',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
          )
          if (r) {
            n++
            emps.push(emp + ':' + r.getFloat('valor'))
          }
        } catch (_) {}
      }
      out.agregado.push({ per: per, lojas: n, vals: emps })
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
