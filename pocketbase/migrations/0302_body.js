/// <reference path="../pb_data/types.d.ts" />
/** Lê o CORPO do erro 400 da rota. Só leitura. */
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
    let corpo = ''
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      corpo = String(JSON.stringify(r.json || {})).slice(0, 400)
    } catch (e) {
      corpo = 'EXC ' + String(e).slice(0, 100)
    }
    throw new Error('BODY::' + corpo)
  },
  function (app) {},
)
