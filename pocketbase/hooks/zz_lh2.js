/** SONDA TEMPORARIA — 24/12/2026. Le hook por faixas. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_lh2', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const ini = Number(q.ini || 0)
  const tam = Number(q.tam || 120000)
  const nome = String(q.arquivo || 'casafruti_grupos_arvore')
  const dir = '/data/portal-de-gestao-executivo-b4d94/pb_hooks'
  let alvo = ''
  try {
    for (const f of $os.readDir(dir)) {
      const n = String(f.name ? f.name() : f)
      if (n.indexOf(nome) === 0 && n.indexOf('.pb.src.js') > 0) alvo = dir + '/' + n
    }
  } catch (_) {}
  if (!alvo) return e.json(200, { erro: 'nao achou ' + nome })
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
  return e.json(200, {
    arquivo: alvo,
    total: txt.length,
    ini: ini,
    trecho: txt.slice(ini, ini + tam),
  })
})
