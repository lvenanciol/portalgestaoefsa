/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = 150000
  let bruto = null
  try {
    bruto = $os.readFile('pb_hooks/casafruti_grupos_arvore.pb.src.js')
  } catch (err) {
    return e.json(500, { erro: String(err).slice(0, 120) })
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
