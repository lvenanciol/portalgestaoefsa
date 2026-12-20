/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/zzmatriz',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const EMPS = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    const out = []
    for (const per of ['202511', '202512', '202610', '202611', '202612']) {
      for (const emp of EMPS) {
        let ag = null
        try {
          const r = $app.findFirstRecordByFilter(
            'casafruti_estoque_agregado',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
          )
          if (r) ag = { v: r.getFloat('valor'), i: r.getInt('itens') }
        } catch (_) {}
        let s2 = 0,
          s1 = 0
        try {
          s2 =
            Number(
              $app.countRecords(
                'casafruti_estoque_periodo',
                "periodo='" + per + "' && codemp=" + emp + ' && sequencia=2',
              ),
            ) || 0
        } catch (_) {}
        try {
          s1 =
            Number(
              $app.countRecords(
                'casafruti_estoque_periodo',
                "periodo='" + per + "' && codemp=" + emp + ' && sequencia=1',
              ),
            ) || 0
        } catch (_) {}
        out.push({
          per: per,
          emp: emp,
          ag: ag ? ag.v : null,
          agIt: ag ? ag.i : null,
          s1: s1,
          s2: s2,
        })
      }
    }
    return e.json(200, { m: out })
  },
  $apis.requireAuth(),
)
