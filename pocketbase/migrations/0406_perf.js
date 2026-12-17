/// <reference path="../pb_data/types.d.ts" />
/** Mede o tempo da rota sem-custo-lojas e sem-custo-itens. SO MEDICAO. */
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
      } catch (_) {}
      return { ms: Date.now() - t0, http: st, n: n }
    }

    const out = {}
    out.n1 = medir(base + '/backend/v1/casafruti/sem-custo-lojas?ano=2026&mes=12&meses=3')
    out.n2_loja6 = medir(
      base + '/backend/v1/casafruti/sem-custo-itens?ano=2026&mes=12&empresa=6&meses=3',
    )
    throw new Error('PERF::' + JSON.stringify(out))
  },
  function (app) {},
)
