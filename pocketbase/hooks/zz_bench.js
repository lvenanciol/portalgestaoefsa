/// <reference path="../pb_data/types.d.ts" />
// SONDA DE TEMPO — 21/12/2026. Mede as duas leituras pesadas do CMV.
routerAdd('GET', '/backend/v1/zz/bench', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })
  const per = String(e.request.url.query().get('per') || '202609')
  const out = {}

  // A) produto_metricas em paginas de 1000 (o que o codigo faz)
  let t = Date.now(),
    pg = 0,
    linhas = 0
  try {
    while (pg < 60) {
      const it = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + per + "'",
        'id',
        1000,
        pg * 1000,
      )
      if (!it || !it.length) break
      linhas += it.length
      if (it.length < 1000) break
      pg++
    }
  } catch (err) {
    out.erroA = String(err).slice(0, 120)
  }
  out.produto_metricas = { ms: Date.now() - t, paginas: pg, linhas: linhas }

  // B) grupo_metricas em 1 pagina
  t = Date.now()
  let g = 0
  try {
    const it2 = $app.findRecordsByFilter(
      'casafruti_grupo_metricas',
      "periodo = '" + per + "'",
      'id',
      1000,
      0,
    )
    g = (it2 || []).length
  } catch (err) {
    out.erroB = String(err).slice(0, 120)
  }
  out.grupo_metricas = { ms: Date.now() - t, linhas: g }

  // C) cmv_grupo
  t = Date.now()
  let c = 0
  try {
    const it3 = $app.findRecordsByFilter(
      'casafruti_cmv_grupo',
      "periodo = '" + per + "'",
      'id',
      1000,
      0,
    )
    c = (it3 || []).length
  } catch (err) {
    out.erroC = String(err).slice(0, 120)
  }
  out.cmv_grupo = { ms: Date.now() - t, linhas: c }

  return e.json(200, out)
})
