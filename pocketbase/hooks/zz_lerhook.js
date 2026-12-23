/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA TEMPORARIA — 22/12/2026. Le um hook do disco do pod em partes.
 * REMOVER depois da medicao.
 */
routerAdd('GET', '/backend/v1/casafruti/_lerhook', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const nome = String(q.arquivo || '').replace(/[^a-z0-9_]/gi, '')
  const ini = parseInt(String(q.ini || '0'), 10) || 0
  const tam = Math.min(120000, Math.max(1000, parseInt(String(q.tam || '100000'), 10) || 100000))
  if (!nome) return e.json(400, { ok: false, erro: 'informe ?arquivo=' })
  try {
    const txt = $os.readFile('pb_hooks/' + nome + '.pb.src.js')
    const s = String(txt)
    return e.json(200, {
      ok: true,
      arquivo: nome,
      total: s.length,
      ini: ini,
      fim: Math.min(s.length, ini + tam),
      parte: s.slice(ini, ini + tam),
    })
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err).slice(0, 200) })
  }
})
