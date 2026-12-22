/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = {}
  for (const nome of ['tarefas', 'cotacoes', 'cotacoes_itens', 'cotacoes_propostas']) {
    try {
      const c = $app.findCollectionByNameOrId(nome)
      const campos = {}
      const lista = c.fields || []
      for (let i = 0; i < lista.length; i++) {
        const f = lista[i]
        const nm = f.name || f.Name || 'campo' + i
        if (['descricao', 'anexos', 'titulo', 'observacoes', 'especificacao'].indexOf(nm) >= 0) {
          campos[nm] = {
            type: f.type || f.Type,
            max: f.max || f.Max,
            maxSize: f.maxSize,
            maxSelect: f.maxSelect,
            valorMax: f.valueMax,
          }
        }
      }
      out[nome] = campos
    } catch (er) {
      out[nome] = { erro: String(er).slice(0, 150) }
    }
  }
  return e.json(200, out)
})
