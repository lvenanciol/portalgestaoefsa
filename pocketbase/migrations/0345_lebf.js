/// <reference path="../pb_data/types.d.ts" />
/** Le bf_a. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'bf_a' })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('B::' + p)
  },
  function (app) {},
)
