/// <reference path="../pb_data/types.d.ts" />
/** Le a prova. Só leitura. */
migrate(
  function (app) {
    let p = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'prova_resumo_local',
      })
      p = String(rec.getString('payload') || '')
    } catch (e) {
      p = 'ausente'
    }
    throw new Error('P::' + p)
  },
  function (app) {},
)
