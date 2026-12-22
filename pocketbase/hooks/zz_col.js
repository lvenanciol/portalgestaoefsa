/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  let out = 'inicio'
  try {
    const c = $app.findCollectionByNameOrId('tarefas')
    out = 'tipo campos=' + typeof c.fields + ' keys=' + Object.keys(c).join(',')
    let lista = null
    try {
      lista = c.fields()
    } catch (_) {}
    out += ' | fields()=' + (lista ? lista.length : 'n/a')
    if (lista) {
      for (let i = 0; i < lista.length; i++) {
        const f = lista[i]
        if ((f.name || '') === 'descricao')
          out += ' | descricao type=' + f.type + ' max=' + f.max + ' valueMax=' + f.valueMax
      }
    }
  } catch (er) {
    out = 'ERR ' + String(er).slice(0, 200)
  }
  return e.json(200, { r: out })
})
