/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — diagnostico detCache. Remover. */
routerAdd('GET', '/backend/v1/zz/dbg', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = { tentativas: [] }
  try {
    const rc = $app.findRecordsByFilter(
      'sankhya_cache',
      "chave ~ 'casafruti_estoq_p_'",
      'gerado_em',
      500,
      0,
    )
    out.q1 = {
      n: (rc || []).length,
      amostra:
        ((rc || [])[0] || { getString: null }) && (rc && rc.length ? rc[0].getString('chave') : ''),
    }
  } catch (e1) {
    out.q1 = { erro: String(e1).slice(0, 200) }
  }
  try {
    const rc2 = $app.findRecordsByFilter(
      'sankhya_cache',
      "chave ~ 'casafruti_estoq_p_'",
      '',
      500,
      0,
    )
    out.q2 = { n: (rc2 || []).length }
  } catch (e2) {
    out.q2 = { erro: String(e2).slice(0, 200) }
  }
  try {
    const rc3 = $app.findRecordsByFilter('sankhya_cache', '', 'gerado_em', 5, 0)
    out.q3 = {
      n: (rc3 || []).length,
      chaves: (rc3 || []).map(function (r) {
        return r.getString('chave')
      }),
    }
  } catch (e3) {
    out.q3 = { erro: String(e3).slice(0, 200) }
  }
  return e.json(200, out)
})
