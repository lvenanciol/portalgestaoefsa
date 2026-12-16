/// <reference path="../pb_data/types.d.ts" />
/** PROVA a4 — a data voltou na nuvem? Só leitura. */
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
    for (const nv of ['pai', 'filho']) {
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=' +
            nv +
            (nv === 'filho' ? '&pai=100000' : '') +
            '&tipo=cmv&nuvem=1',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 90,
        })
        const j = r.json || {}
        out[nv] = {
          http: r.statusCode,
          chaves: Object.keys(j),
          atualizado_em: j.atualizado_em,
          grupos: (j.grupos || []).length,
        }
      } catch (e) {
        out[nv] = 'erro ' + String(e).slice(0, 60)
      }
    }
    throw new Error('PV4::' + JSON.stringify(out))
  },
  function (app) {},
)
