/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const nome = String(e.request.url.query().get('c') || '')
  const out = { nome: nome }
  try {
    const col = $app.findCollectionByNameOrId(nome)
    out.indexes = col.indexes || []
    out.campos = (col.fields || []).map(function (f) {
      return { n: f.name, t: f.type, req: f.required }
    })
  } catch (err) {
    out.erro = String(err).slice(0, 120)
  }
  return e.json(200, out)
})
