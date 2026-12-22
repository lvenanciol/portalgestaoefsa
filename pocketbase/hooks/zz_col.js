/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  let txt = ''
  for (const nome of ['tarefas', 'cotacoes', 'cotacoes_itens']) {
    try {
      const c = $app.findCollectionByNameOrId(nome)
      const lista = c.fields || []
      txt += '### ' + nome + '\n'
      for (let i = 0; i < lista.length; i++) {
        const f = lista[i]
        const nm = String(f.name || '')
        if (['descricao', 'anexos', 'titulo', 'observacoes', 'especificacao'].indexOf(nm) < 0)
          continue
        txt +=
          nm +
          ' | type=' +
          String(f.type) +
          ' | max=' +
          String(f.max) +
          ' | valueMax=' +
          String(f.valueMax) +
          ' | maxSelect=' +
          String(f.maxSelect) +
          ' | maxSize=' +
          String(f.maxSize) +
          '\n'
      }
    } catch (er) {
      txt += '### ' + nome + ' ERRO ' + String(er).slice(0, 120) + '\n'
    }
  }
  return e.string(200, txt)
})
