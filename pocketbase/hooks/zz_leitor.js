/// <reference path="../pb_data/types.d.ts" />
// LEITOR TEMPORARIO — 21/12/2026. Apagado apos as edicoes do dia.
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })
  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0) return e.json(400, { erro: 'path invalido' })
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = Math.min(
    200000,
    parseInt(String(e.request.url.query().get('len') || '150000'), 10) || 150000,
  )
  let bruto = null
  try {
    bruto = $os.readFile(rel)
  } catch (err) {
    return e.json(500, { erro: 'readFile: ' + String(err).slice(0, 160) })
  }
  if (typeof bruto === 'string') {
    const total0 = bruto.length
    const f0 = bruto.slice(off, off + len)
    return e.json(200, {
      total: total0,
      off: off,
      len: f0.length,
      proximo: off + f0.length < total0 ? off + f0.length : null,
      txt: f0,
    })
  }
  const total = bruto.length
  const fatia = []
  const fim = Math.min(total, off + len)
  for (let i = off; i < fim; i++) fatia.push(Number(bruto[i]) & 255)
  return e.json(200, {
    total: total,
    off: off,
    len: fatia.length,
    proximo: fim < total ? fim : null,
    bytes: fatia,
  })
})
