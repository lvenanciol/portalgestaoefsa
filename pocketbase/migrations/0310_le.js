/// <reference path="../pb_data/types.d.ts" />
/** Le o diagnostico da recarga. Só leitura. */
migrate(
  function (app) {
    const out = {}
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'diag_recarga_emp11',
      })
      out.payload = String(rec.getString('payload') || '').slice(0, 400)
      out.gerado_em = rec.getString('gerado_em')
    } catch (e) {
      out.erro = String(e).slice(0, 60)
    }
    throw new Error('D::' + JSON.stringify(out))
  },
  function (app) {},
)
