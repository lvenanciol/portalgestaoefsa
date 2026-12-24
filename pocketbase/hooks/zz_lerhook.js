/** SONDA TEMPORARIA — 24/12/2026. Le o hook por faixas. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_lerhook_cmc', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const ini = Number(q.ini || 0)
  const tam = Number(q.tam || 60000)
  const cwd = String($os.getwd())
  const dir = String(
    $os.readDir(cwd + '/pb_hooks') ? cwd + '/pb_hooks' : cwd + '/pocketbase/pb_hooks',
  )
  let alvo = ''
  for (const f of $os.readDir(dir)) {
    const n = String(f.name ? f.name() : f)
    if (n.indexOf('casafruti_grupos_arvore') === 0 && n.indexOf('.pb.src.js') > 0)
      alvo = dir + '/' + n
    if (
      !alvo &&
      n.indexOf('casafruti_grupos_arvore') === 0 &&
      n.slice(-3) === '.js' &&
      n.indexOf('pb.src') > 0
    )
      alvo = dir + '/' + n
  }
  if (!alvo)
    return e.json(200, {
      erro: 'nao achou',
      dir: dir,
      lista: $os.readDir(dir).map(function (x) {
        return String(x.name ? x.name() : x)
      }),
    })
  const raw = $os.readFile(alvo)
  let txt = ''
  try {
    txt = String(raw)
  } catch (_) {}
  if (typeof raw !== 'string') {
    try {
      txt = raw
        .map(function (b) {
          return String.fromCharCode(b)
        })
        .join('')
    } catch (_) {}
  }
  if (txt.length < 1000) {
    try {
      const arr = String(raw).split(',')
      txt = arr
        .map(function (x) {
          return String.fromCharCode(Number(x))
        })
        .join('')
    } catch (_) {}
  }
  return e.json(200, {
    arquivo: alvo,
    total: txt.length,
    ini: ini,
    trecho: txt.slice(ini, ini + tam),
  })
})
