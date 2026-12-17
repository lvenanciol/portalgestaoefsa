/// <reference path="../pb_data/types.d.ts" />
/** Mede N1 e N2 duas vezes: frio e quente (cache). SO MEDICAO. */
migrate(
  function (app) {
    let base = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
      base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const medir = function (url) {
      const t0 = Date.now()
      let st = 0
      let n = 0
      let hit = null
      try {
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tk },
          timeout: 280,
        })
        st = r.statusCode
        const j = r.json || {}
        n = (j.lojas || j.itens || []).length
        hit = j.cache ? j.cache.hit : null
      } catch (_) {}
      return { ms: Date.now() - t0, http: st, n: n, cache: hit }
    }
    const n1 = base + '/backend/v1/casafruti/sem-custo-lojas?ano=2026&mes=12&meses=3'
    const n2 = base + '/backend/v1/casafruti/sem-custo-itens?ano=2026&mes=12&empresa=6&meses=3'
    const out = {}
    out.n1_frio = medir(n1 + '&forcar=1')
    out.n1_quente = medir(n1)
    out.n2_frio = medir(n2 + '&forcar=1')
    out.n2_quente = medir(n2)
    throw new Error('P2::' + JSON.stringify(out))
  },
  function (app) {},
)
