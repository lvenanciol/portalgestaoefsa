/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const periodo = String(q.periodo || '202612')
    const out = { emp: emp, testes: [] }

    const tenta = function (rot, col, filtro, sort, lim) {
      try {
        const rs = $app.findRecordsByFilter(col, filtro, sort, lim || 1000, 0)
        out.testes.push(rot + '=' + (rs ? rs.length : 'null'))
      } catch (err) {
        out.testes.push(rot + ' ERRO: ' + String(err).slice(0, 150))
      }
    }

    /* variações do filtro de custo */
    tenta(
      'A-or+codemp',
      'casafruti_custo',
      '(codprod = 21510 || codprod = 15307) && codemp = ' + emp,
      '-data_ref',
    )
    tenta(
      'B-codemp+or',
      'casafruti_custo',
      'codemp = ' + emp + ' && (codprod = 21510 || codprod = 15307)',
      '-data_ref',
    )
    tenta('C-so-codprod', 'casafruti_custo', '(codprod = 21510 || codprod = 15307)', '-data_ref')
    tenta('D-um-prod', 'casafruti_custo', 'codprod = 21510', '-data_ref')
    tenta('E-um-prod+emp', 'casafruti_custo', 'codprod = 21510 && codemp = 8', '-data_ref')
    tenta('F-so-emp', 'casafruti_custo', 'codemp = 1', '-data_ref')
    tenta(
      'G-sem-sort',
      'casafruti_custo',
      '(codprod = 21510 || codprod = 15307) && codemp = ' + emp,
      '',
    )
    tenta(
      'H-data-sort',
      'casafruti_custo',
      '(codprod = 21510 || codprod = 15307) && codemp = ' + emp,
      '-data_ref,-id',
    )

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
