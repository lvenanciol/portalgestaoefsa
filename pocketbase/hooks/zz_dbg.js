/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/dbg', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = { passos: [] }
  const detCache = {}
  try {
    let pc = 0
    let voltas = 0
    while (pc < 40) {
      voltas++
      const rc = $app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_estoq_p_'",
        'gerado_em',
        500,
        pc * 500,
      )
      out.passos.push('volta ' + voltas + ' n=' + (rc || []).length)
      if (!rc || !rc.length) break
      for (const c of rc) {
        const k = String(c.getString('chave') || '')
        const mm = k.match(/^casafruti_estoq_p_[a-z]+_([0-9]+)_([0-9]{8})_[0-9]+$/)
        if (mm) detCache[mm[1] + '|' + mm[2]] = 1
      }
      if (rc.length < 500) break
      pc++
    }
  } catch (e1) {
    out.erro = String(e1).slice(0, 250)
  }
  out.detKeys = Object.keys(detCache)
  // agora replica a leitura do historico
  try {
    const linhas = $app.findRecordsByFilter(
      'casafruti_estoque_hist',
      "tipo_estoque = 'contagem' && codemp = 1",
      'codemp,-data_ref',
      2000,
      0,
    )
    out.hist = (linhas || []).slice(0, 4).map(function (r) {
      const ce = r.getInt('codemp')
      const dt = String(r.get('data_ref') || '').slice(0, 10)
      const chave = String(ce) + '|' + dt.replace(/-/g, '')
      return { dt: dt, chave: chave, tem: !!detCache[chave] }
    })
  } catch (e2) {
    out.erro2 = String(e2).slice(0, 250)
  }
  return e.json(200, out)
})
