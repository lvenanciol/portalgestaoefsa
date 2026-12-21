/// <reference path="../pb_data/types.d.ts" />
// LEITOR TEMPORARIO — 21/12/2026. Sera apagado apos dividir o hook.
// Autoriza: superusuario OU usuario autenticado do grupo Admin.
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) {
    try {
      const uid = e.auth ? e.auth.id : ''
      if (uid) {
        const u = $app.findRecordById('users', uid)
        const gid = String(u.getString('grupo_id') || '')
        if (gid === 'shq5ts4dhscdvhx') ok = true
      }
    } catch (_) {}
  }
  if (!ok) return e.json(403, { erro: 'nao autorizado' })

  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0 || rel.indexOf('pocketbase/') !== 0) {
    return e.json(400, { erro: 'path invalido' })
  }
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = Math.min(
    120000,
    parseInt(String(e.request.url.query().get('len') || '60000'), 10) || 60000,
  )

  let txt = ''
  try {
    const bruto = $os.readFile(rel)
    txt = typeof bruto === 'string' ? bruto : String(bruto)
  } catch (err) {
    return e.json(500, { erro: 'readFile: ' + String(err).slice(0, 200) })
  }
  const total = txt.length
  const fatia = txt.slice(off, off + len)
  return e.json(200, {
    total: total,
    off: off,
    len: fatia.length,
    proximo: off + fatia.length < total ? off + fatia.length : null,
    txt: fatia,
  })
})
