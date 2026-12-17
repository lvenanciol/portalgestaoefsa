/// <reference path="../pb_data/types.d.ts" />
/** Le final_prova. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'final_prova' })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('F::' + p)
  },
  function (app) {},
)
