/** SONDA TEMPORARIA — 24/12/2026. Por que 130200/130300 nao entram. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_outros2', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const out = { produto_metricas: [], grupos: [] }
  // 1) produto_metricas: quantos produtos por codgrupo/dentro de OUTROS em nov/2026
  try {
    let pg = 1
    while (pg <= 20) {
      const l = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202611' && (codgrupo = 130100 || codgrupo = 130200 || codgrupo = 130300)",
        '',
        500,
        (pg - 1) * 500,
      )
      if (!l || !l.length) break
      for (const r of l) {
        out.produto_metricas.push({
          codgrupo: r.getInt('codgrupo'),
          codgrupai: r.getInt('codgrupai'),
          codprod: r.getInt('codprod'),
          fat: r.getFloat('fat'),
          custo: r.getFloat('custo'),
        })
      }
      if (l.length < 500) break
      pg++
    }
  } catch (er) {
    out.erro1 = String(er)
  }
  // 2) o mapa de grupos que a carga usa: TGFGRU tem 130200/130300?
  return e.json(200, out)
})
