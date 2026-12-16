/// <reference path="../pb_data/types.d.ts" />
/** A chave de progresso existe e tem pct/etapa? Só leitura. */
migrate(
  function (app) {
    const out = {}
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des_prog_2026_12',
      })
      out.existe = true
      out.gerado_em = rec.getString('gerado_em')
      out.payload = String(rec.getString('payload') || '').slice(0, 120)
    } catch (e) {
      out.existe = false
      out.erro = String(e).slice(0, 60)
    }
    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
