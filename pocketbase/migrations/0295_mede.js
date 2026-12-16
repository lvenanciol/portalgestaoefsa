/// <reference path="../pb_data/types.d.ts" />
/** MEDE o N1 apenas. Só leitura. */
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
    let ms = 0
    let n = 0
    let http = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 190,
      })
      ms = new Date().getTime() - t
      http = r.statusCode
      n = ((r.json && r.json.grupos) || []).length
    } catch (e) {
      throw new Error('MED::{"erro":"' + String(e).slice(0, 60) + '"}')
    }
    throw new Error('MED::{"N1_ms":' + ms + ',"http":' + http + ',"linhas":' + n + '}')
  },
  function (app) {},
)
