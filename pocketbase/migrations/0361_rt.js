/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DE RUNTIME DA ROTA — a rota lê 10 linhas do agregado, é rápida.
 * inventario deve dar 200; atual deve dar 409 (a guarda).
 */
migrate(
  function (app) {
    let u = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        u = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const out = {}
    const chamar = function (rot, qs) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: u + '/backend/v1/casafruti/estoque-resumo?' + qs,
          method: 'GET',
          headers: { Authorization: tk },
          timeout: 90,
        })
        let c = null
        try {
          c = r.json
        } catch (_) {
          c = String(r.body || '').slice(0, 100)
        }
        out[rot] = { http: r.statusCode, ms: new Date().getTime() - t, c: c }
      } catch (e) {
        out[rot] = { http: -1, e: String(e).slice(0, 70) }
      }
    }
    chamar('inv', 'ano=2026&mes=12')
    chamar('atu', 'ano=2026&mes=12&tipo_estoque=atual')
    throw new Error('RT::' + JSON.stringify(out).slice(0, 1400))
  },
  function (app) {},
)
