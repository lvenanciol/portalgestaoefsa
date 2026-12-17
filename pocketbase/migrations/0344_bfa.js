/// <reference path="../pb_data/types.d.ts" />
/** Backfill do agregado: 5 lojas por rodada. Sem throw. */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const lojas = [1, 3, 4, 6, 7]
    const res = []
    for (const emp of lojas) {
      const t = new Date().getTime()
      let ok = 0
      let corpo = ''
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/estoque-agregado-backfill?ano=2026&mes=12&empresa=' +
            emp,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 280,
        })
        ok = r.statusCode
        corpo = String(r.body || '').slice(0, 160)
      } catch (er) {
        ok = -1
        corpo = String(er).slice(0, 60)
      }
      res.push({ emp: emp, http: ok, ms: new Date().getTime() - t, r: corpo })
    }
    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'bf_a' })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'bf_a')
      }
      rec.set('payload', JSON.stringify(res))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[BF-A] ' + JSON.stringify(res).slice(0, 300))
  },
  function (app) {},
)
