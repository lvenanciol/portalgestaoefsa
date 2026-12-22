/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = {}
  for (const nome of ['tarefas', 'cotacoes', 'cotacoes_itens']) {
    try {
      const c = $app.findCollectionByNameOrId(nome)
      const campos = []
      const lista = c.fields || []
      for (let i = 0; i < lista.length; i++) {
        const f = lista[i]
        campos.push({
          n: f.name,
          t: f.type,
          max: f.max,
          vmax: f.valueMax,
          maxSelect: f.maxSelect,
          maxSize: f.maxSize,
        })
      }
      out[nome] = campos
    } catch (er) {
      out[nome] = 'ERR ' + String(er).slice(0, 120)
    }
  }
  return e.json(200, out)
})
