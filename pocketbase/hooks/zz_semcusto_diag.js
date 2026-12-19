/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const out = { testes: [] }
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        '(codprod = 21510 || codprod = 15307) && codemp = 8',
        '-data_ref',
        10,
        0,
      )
      out.n = rs.length
      for (let i = 0; i < rs.length && i < 3; i++) {
        const r = rs[i]
        out.testes.push({
          idx: i,
          getInt_codprod: r.getInt('codprod'),
          get_codprod: r.get('codprod'),
          getString_codprod: r.getString('codprod'),
          getFloat_cus: r.getFloat('cussemicm'),
          get_cus: r.get('cussemicm'),
          getInt_emp: r.getInt('codemp'),
          get_data: r.getString('data_ref'),
          id: r.id,
        })
      }
    } catch (err) {
      out.erro = String(err).slice(0, 300)
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
