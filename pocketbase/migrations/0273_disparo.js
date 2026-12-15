/// <reference path="../pb_data/types.d.ts" />
/** Chama a rota do N1 uma vez para gerar os marcos. Leitura. */
migrate(
  function (app) {
    let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (!pbUrl || pbUrl.indexOf('http') !== 0) {
      pbUrl = ''
      try {
        const st = app.settings()
        const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
        if (host && host.indexOf('http') === 0) {
          const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
          pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
        }
      } catch (_) {}
    }
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const t0 = new Date().getTime()
    let http = 0
    let grupos = 0
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      http = r.statusCode
      grupos = ((r.json && r.json.grupos) || []).length
    } catch (e) {}
    throw new Error(
      'DISPARO::' +
        JSON.stringify({ total_ms: new Date().getTime() - t0, http: http, grupos: grupos }),
    )
  },
  function (app) {},
)
