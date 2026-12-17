/// <reference path="../pb_data/types.d.ts" />
/** Le par_final. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'par_final' })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('F::' + p)
  },
  function (app) {},
)
