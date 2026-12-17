/// <reference path="../pb_data/types.d.ts" />
/** Le o resultado da paridade v2. Só leitura. */
migrate(
  function (app) {
    let payload = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'paridade_v2' })
      payload = String(rec.getString('payload') || '')
    } catch (e) {
      payload = 'ausente'
    }
    throw new Error('P::' + payload)
  },
  function (app) {},
)
