/** SONDA TEMPORARIA — 24/12/2026. Le o hook por faixas. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_lh', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const ini = Number(q.ini || 0)
  const tam = Number(q.tam || 120000)
  const alvo = '/data/portal-de-gestao-executivo-b4d94/pb_hooks/casafruti_grupos_arvore.pb.src.js'
  const raw = $os.readFile(alvo)
  let txt = ''
  try {
    txt = String(raw)
  } catch (_) {}
  if (typeof raw !== 'string' || txt.length < 1000) {
    try {
      txt = String(raw)
        .split(',')
        .map(function (x) {
          return String.fromCharCode(Number(x))
        })
        .join('')
    } catch (_) {}
  }
  return e.json(200, { total: txt.length, ini: ini, trecho: txt.slice(ini, ini + tam) })
})
