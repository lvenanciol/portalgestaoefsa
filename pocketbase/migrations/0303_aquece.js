/// <reference path="../pb_data/types.d.ts" />
/**
 * AQUECE E GRAVA — sem `throw` no fim, para não dar ROLLBACK.
 * Faz o mesmo que o cron `casafruti_arv_aquecer` fará de hora em hora.
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const chave = 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas'

    let corpo = null
    try {
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      if (r.statusCode === 200) corpo = r.json
    } catch (e) {}

    if (corpo && corpo.grupos && corpo.grupos.length) {
      try {
        const col = app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', chave)
        }
        rec.set('payload', JSON.stringify(corpo))
        rec.set('gerado_em', new Date().toISOString())
        app.save(rec)
        console.log('[arv-aquecer] gravado manual: ' + chave + ' grupos=' + corpo.grupos.length)
      } catch (e) {
        console.log('[arv-aquecer] gravar falhou: ' + String(e).slice(0, 100))
      }
    }
    /* termina normalmente — nada de throw, senão o PocketBase dá ROLLBACK */
  },
  function (app) {},
)
