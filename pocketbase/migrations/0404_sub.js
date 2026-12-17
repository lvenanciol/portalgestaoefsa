/// <reference path="../pb_data/types.d.ts" />
/** Como o campo `subtarefas` e gravado de verdade? SO LEITURA. */
migrate(
  function (app) {
    const out = { tipo: '', amostras: [], comSubs: 0 }
    try {
      const col = app.findCollectionByNameOrId('tarefas')
      for (const f of col.fields || []) {
        if (f.name === 'subtarefas') out.tipo = String(f.type) + ' | maxSize=' + (f.maxSize || '')
      }
    } catch (_) {}
    try {
      const rs = app.findRecordsByFilter('tarefas', '', '-created', 60, 0)
      for (const r of rs || []) {
        const v = r.get('subtarefas')
        const s = typeof v === 'string' ? v : JSON.stringify(v || null)
        if (s && s !== 'null' && s !== '[]' && s !== '""' && s !== '') {
          out.comSubs++
          if (out.amostras.length < 3) {
            out.amostras.push({
              titulo: String(r.getString('titulo')).slice(0, 22),
              tipo_js: typeof v,
              valor: String(s).slice(0, 220),
            })
          }
        }
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    throw new Error('SUB::' + JSON.stringify(out))
  },
  function (app) {},
)
