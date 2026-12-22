/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — cobertura por periodo. Remover depois. */
routerAdd('GET', '/backend/v1/zz/periodos', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  let hist = []
  try {
    hist = $app.findRecordsByFilter('casafruti_estoque_hist', '', 'codemp,data_ref', 2000, 0)
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err) })
  }
  // detalhe: datas reais em estoque_periodo
  const det = {}
  try {
    let off = 0
    while (true) {
      const lote = $app.findRecordsByFilter('casafruti_estoque_periodo', '', 'id', 1000, off)
      if (!lote || !lote.length) break
      for (const r of lote) {
        det[r.getInt('codemp') + '|' + String(r.get('data_ref')).slice(0, 10)] = 1
      }
      off += 1000
      if (lote.length < 1000) break
    }
  } catch (_) {}
  // agregado (estoque_resumo): fechamento por competencia
  const resumo = {}
  try {
    const rr = $app.findRecordsByFilter('casafruti_estoque_resumo', '', 'codemp,periodo', 3000, 0)
    for (const r of rr) {
      resumo[
        r.getInt('codemp') + '|' + r.getString('periodo') + '|' + r.getString('tipo_estoque')
      ] = {
        itens: r.getInt('itens'),
        valor: r.getFloat('valor'),
        data: String(r.get('data_ref')).slice(0, 10),
      }
    }
  } catch (_) {}
  const cont = {}
  for (const h of hist) {
    const p = h.getString('periodo')
    if (!cont[p]) cont[p] = { periodo: p, meses: 0, datas: {}, lojas: {}, det: 0, linhas: 0 }
    const c = cont[p]
    c.linhas++
    c.datas[String(h.get('data_ref')).slice(0, 10)] = 1
    c.lojas[h.getInt('codemp')] = 1
    if (det[h.getInt('codemp') + '|' + String(h.get('data_ref')).slice(0, 10)]) c.det++
  }
  const out = []
  for (const p of Object.keys(cont)) {
    const c = cont[p]
    out.push({
      periodo: p,
      linhas: c.linhas,
      datas: Object.keys(c.datas).length,
      lojas: Object.keys(c.lojas).length,
      comDetalhe: c.det,
    })
  }
  out.sort(function (a, b) {
    return a.periodo < b.periodo ? 1 : -1
  })
  const perResumo = {}
  for (const k of Object.keys(resumo)) {
    const p = k.split('|')[1]
    perResumo[p] = (perResumo[p] || 0) + 1
  }
  return e.json(200, {
    ok: true,
    periodos: out,
    resumoPorPeriodo: perResumo,
    linhasResumo: Object.keys(resumo).length,
  })
})
