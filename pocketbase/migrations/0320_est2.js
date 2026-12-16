/// <reference path="../pb_data/types.d.ts" />
/** Estado da chave de progresso. Só leitura. */
migrate(
  function (app) {
    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1
    const out = {}
    try {
      const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des_prog_' + ano + '_' + mes,
      })
      out.prog = {
        gerado_em: r.getString('gerado_em'),
        payload: String(r.getString('payload') || '').slice(0, 80),
      }
    } catch (e) {
      out.prog = { existe: false }
    }
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
