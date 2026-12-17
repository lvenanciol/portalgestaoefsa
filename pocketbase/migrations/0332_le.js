/// <reference path="../pb_data/types.d.ts" />
/** Le o resultado do passo 1. Só leitura. */
migrate(
  function (app) {
    let payload = ''
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'paridade_resumo_estoque',
      })
      payload = String(rec.getString('payload') || '')
    } catch (e) {
      payload = 'ausente: ' + String(e).slice(0, 50)
    }
    throw new Error('PAR1::' + payload)
  },
  function (app) {},
)
