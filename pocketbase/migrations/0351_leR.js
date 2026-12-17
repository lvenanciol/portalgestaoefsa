/// <reference path="../pb_data/types.d.ts" />
/** Le rota_resumo_ok. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'rota_resumo_ok',
      })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('R::' + p)
  },
  function (app) {},
)
