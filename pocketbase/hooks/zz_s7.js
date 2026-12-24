/** SONDA TEMPORARIA — 24/12/2026. Apaga caches de CMC velhos. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_s7', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const pat = String(q.pat || 'casafruti_cmc_v8_202612')
  const apagar = String(q.apagar || '') === '1'
  const achados = []
  try {
    const lote = $app.findRecordsByFilter('sankhya_cache', 'chave ~ {:p}', '', 200, 0, { p: pat })
    for (const r of lote || []) {
      achados.push(r.getString('chave'))
      if (apagar) {
        try {
          $app.delete(r)
        } catch (ed) {
          achados.push('ERRO:' + String(ed).slice(0, 80))
        }
      }
    }
  } catch (er) {
    return e.json(200, { erro: String(er).slice(0, 200) })
  }
  return e.json(200, { pat: pat, apagar: apagar, achados: achados })
})
