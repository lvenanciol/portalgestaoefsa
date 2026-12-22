/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — schema de tarefas/cotacoes. Remover. */
routerAdd('GET', '/backend/v1/zz/col', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const nomes = ['tarefas', 'cotacoes', 'cotacoes_itens', 'cotacoes_propostas']
  const out = {}
  for (const nome of nomes) {
    try {
      const c = $app.findCollectionByNameOrId(nome)
      const campos = {}
      for (const f of c.fields) {
        campos[f.name] = {
          type: f.type,
          max: f.max,
          maxSize: f.maxSize,
          maxSelect: f.maxSelect,
          options: f.options,
        }
      }
      out[nome] = campos
    } catch (er) {
      out[nome] = { erro: String(er).slice(0, 120) }
    }
  }
  return e.json(200, out)
})
