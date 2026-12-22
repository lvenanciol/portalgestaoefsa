/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — mede o alcance do detalhe (N4). Remover depois. */
routerAdd('GET', '/backend/v1/zz/alcance', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const t0 = Date.now()
  let hist = []
  try {
    hist = $app.findRecordsByFilter('casafruti_estoque_hist', '', 'codemp,data_ref', 2000, 0)
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err) })
  }
  // universo de datas REAIS por loja em estoque_periodo (uma passada so)
  const temDetalhe = {}
  try {
    let off = 0
    const LOTE = 1000
    while (true) {
      const lote = $app.findRecordsByFilter('casafruti_estoque_periodo', '', 'id', LOTE, off)
      if (!lote || !lote.length) break
      for (const r of lote) {
        const k = r.getInt('codemp') + '|' + String(r.get('data_ref')).slice(0, 10)
        temDetalhe[k] = (temDetalhe[k] || 0) + 1
      }
      off += LOTE
      if (lote.length < LOTE) break
      if (Date.now() - t0 > 110000) break
    }
  } catch (err) {
    return e.json(500, { ok: false, erro: 'periodo: ' + String(err) })
  }
  const out = []
  for (const h of hist) {
    const emp = h.getInt('codemp')
    const d = String(h.get('data_ref')).slice(0, 10)
    const k = emp + '|' + d
    out.push({
      emp: emp,
      data: d,
      tipo: h.getString('tipo_estoque'),
      itens: h.getInt('itens'),
      det: temDetalhe[k] || 0,
    })
  }
  const com = out.filter(function (x) {
    return x.det > 0
  }).length
  return e.json(200, {
    ok: true,
    ms: Date.now() - t0,
    linhas: out.length,
    comDetalhe: com,
    semDetalhe: out.length - com,
    datasComDetalhe: Object.keys(temDetalhe).length,
    pct: out.length ? Math.round((com / out.length) * 1000) / 10 : 0,
    itens: out,
  })
})
