/// <reference path="../pb_data/types.d.ts" />
/** Le paridade_10. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'paridade_10' })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('D::' + p)
  },
  function (app) {},
)
