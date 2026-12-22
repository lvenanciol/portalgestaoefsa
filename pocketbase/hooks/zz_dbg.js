/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/dbg', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = {}
  try {
    const rc = $app.findRecordsByFilter(
      'sankhya_cache',
      "chave ~ 'casafruti_estoq_p_'",
      'gerado_em',
      500,
      0,
    )
    const mapa = {}
    const det = {}
    for (const c of rc) {
      const k = String(c.getString('chave') || '')
      const mm = k.match(/^casafruti_estoq_p_[a-z]+_(\d+)_(\d{8})_/)
      mapa[k] = mm ? mm[1] + '|' + mm[2] : 'NAO_CASA'
      if (mm) det[mm[1] + '|' + mm[2]] = 1
    }
    out.total = (rc || []).length
    out.mapa = mapa
    out.detKeys = Object.keys(det)
  } catch (e1) {
    out.erro = String(e1).slice(0, 300)
  }
  out.procura = '1|30112026'
  out.achou = 'ver detKeys'
  return e.json(200, out)
})
