/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/zzcache',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const out = { passos: [] }
    const chave = 'casafruti_inv_v5_8_20261216'
    try {
      const rg = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chave + "'")
      out.passos.push('cabecalho achado=' + !!rg)
      if (rg) {
        const p = rg.getString('payload') || ''
        out.passos.push('payload len=' + p.length + ' corpo=' + p.slice(0, 60))
        const cab = JSON.parse(p)
        out.passos.push(
          'fragmentado=' +
            cab.fragmentado +
            ' partes=' +
            cab.partes +
            ' codemp=' +
            cab.codemp +
            ' tipo=' +
            typeof cab.codemp,
        )
      }
    } catch (ec) {
      out.passos.push('ERRO cab: ' + String(ec).slice(0, 120))
    }
    try {
      const rp = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chave + "_p1'")
      out.passos.push('p1 achado=' + !!rp)
      if (rp) out.passos.push('p1 len=' + (rp.getString('payload') || '').length)
    } catch (ec) {
      out.passos.push('ERRO p1: ' + String(ec).slice(0, 120))
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
