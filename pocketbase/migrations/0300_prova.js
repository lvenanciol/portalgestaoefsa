/// <reference path="../pb_data/types.d.ts" />
/** PROVA — N1 e N2 agora, sem o cron de hora em hora saturando. */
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
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      ms = new Date().getTime() - t
      n = ((r.json && r.json.grupos) || []).length
    } catch (e) {
      throw new Error('P::{"erro":"' + String(e).slice(0, 50) + '"}')
    }
    throw new Error('P::{"N1_ms":' + ms + ',"linhas":' + n + '}')
  },
  function (app) {},
)
