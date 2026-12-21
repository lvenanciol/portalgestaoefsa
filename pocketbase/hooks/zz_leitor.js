/// <reference path="../pb_data/types.d.ts" />
// LEITOR TEMPORARIO — 21/12/2026. Apagado apos dividir o hook.
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })

  if (String(e.request.url.query().get('acao') || '') === 'teste') {
    const r = {}
    // 1) $filesystem
    try {
      const f = $filesystem.fileFromPath('pb_hooks/casafruti_grupos_arvore.pb.src.js')
      const s = f.string()
      r.filesystem = { ok: true, len: s.length, ini: s.slice(0, 60) }
    } catch (err) {
      r.filesystem = 'erro: ' + String(err).slice(0, 120)
    }
    // 2) TextDecoder
    try {
      const b = $os.readFile('pb_hooks/casafruti_grupos_arvore.pb.src.js')
      const s2 = new TextDecoder('utf-8').decode(b)
      r.textdecoder = { ok: true, len: s2.length, ini: s2.slice(0, 60) }
    } catch (err2) {
      r.textdecoder = 'erro: ' + String(err2).slice(0, 120)
    }
    return e.json(200, r)
  }

  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0) return e.json(400, { erro: 'path invalido' })
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = Math.min(
    200000,
    parseInt(String(e.request.url.query().get('len') || '100000'), 10) || 100000,
  )

  let txt = null
  try {
    txt = $filesystem.fileFromPath(rel).string()
  } catch (err) {
    try {
      txt = new TextDecoder('utf-8').decode($os.readFile(rel))
    } catch (err2) {
      return e.json(500, {
        erro: 'leitura: ' + String(err).slice(0, 100) + ' / ' + String(err2).slice(0, 100),
      })
    }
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
