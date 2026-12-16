/// <reference path="../pb_data/types.d.ts" />
/** MEDIÇÃO — N1, N2 e N3 depois de remover o self-join. Só leitura. */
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
    const out = {}
    const medir = function (rot, url) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const j = r.json || {}
        out[rot] = {
          ms: new Date().getTime() - t,
          http: r.statusCode,
          linhas: (j.grupos || j.produtos || []).length,
        }
      } catch (e) {
        out[rot] = { erro: String(e).slice(0, 60) }
      }
    }
    medir(
      'N1',
      pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
    )
    medir(
      'N2',
      pbUrl +
        '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv&forcar=1',
    )
    medir(
      'N3',
      pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100100&tipo=cmv&forcar=1',
    )
    throw new Error('MED::' + JSON.stringify(out))
  },
  function (app) {},
)
