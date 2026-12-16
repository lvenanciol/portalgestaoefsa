/// <reference path="../pb_data/types.d.ts" />
/** MEDE N1 sem forcar (cache quente) — separa custo real de concorrência. */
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
    const out = []
    for (let i = 0; i < 3; i++) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 120,
        })
        out.push({
          ms: new Date().getTime() - t,
          n: ((r.json && r.json.grupos) || []).length,
        })
      } catch (e) {
        out.push({ erro: String(e).slice(0, 40) })
      }
    }
    throw new Error('MED::' + JSON.stringify(out))
  },
  function (app) {},
)
