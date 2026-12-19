/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const out = {}

    $app.findRecordsByFilter(
      'casafruti_produto_metricas',
      "periodo = '202612' && codemp = " + emp + ' && custo <= 0.01 && fat > 0',
      '+codprod',
      1000,
      0,
    )
    const cand = []
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612' && codemp = " + emp + ' && custo <= 0.01 && fat > 0',
        '+codprod',
        1000,
        0,
      )
      for (const r of rs) cand.push(r.getInt('codprod'))
    } catch (err) {
      out.erroCand = String(err).slice(0, 150)
    }
    out.n = cand.length

    /* bloco de 40 com || e && */
    const or = []
    for (const c of cand) or.push('codprod = ' + c)
    const filtro = '(' + or.join(' || ') + ') && codemp = ' + emp
    out.filtro = filtro.slice(0, 120)
    try {
      const rs = $app.findRecordsByFilter('casafruti_custo', filtro, '-data_ref', 1000, 0)
      out.bloco = rs.length
      const vistos = {}
      for (const r of rs) vistos[r.getInt('codprod')] = 1
      out.prodsVistos = Object.keys(vistos).length
      const falta = []
      for (const c of cand) if (!vistos[c]) falta.push(c)
      out.faltam = falta
    } catch (err) {
      out.erroBloco = String(err).slice(0, 200)
    }

    /* tentar produto a produto */
    const um = {}
    const errs = []
    for (const c of cand.slice(0, 5)) {
      try {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + c + ' && codemp = ' + emp,
          '-data_ref',
          5,
          0,
        )
        um[c] = rs.length ? rs[0].getFloat('cussemicm') : null
      } catch (err) {
        errs.push(c + ':' + String(err).slice(0, 80))
      }
    }
    out.um = um
    out.errs = errs
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
