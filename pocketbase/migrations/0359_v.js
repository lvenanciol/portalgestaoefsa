/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DE RUNTIME DA ROTA — depois da guarda de tipo.
 * Chama a rota 2x: inventario (deve dar 200) e atual (deve dar 409).
 * Termina com throw para devolver o resultado no erro do apply — so leitura.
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
    const chamar = function (rotulo, qs) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: u + '/backend/v1/casafruti/estoque-resumo?' + qs,
          method: 'GET',
          headers: { Authorization: tk },
          timeout: 280,
        })
        let corpo = null
        try {
          corpo = r.json
        } catch (_) {
          corpo = String(r.body || '').slice(0, 90)
        }
        out[rotulo] = { http: r.statusCode, ms: new Date().getTime() - t, corpo: corpo }
      } catch (e) {
        out[rotulo] = { http: -1, erro: String(e).slice(0, 70) }
      }
    }
    chamar('inventario', 'ano=2026&mes=12')
    chamar('atual', 'ano=2026&mes=12&tipo_estoque=atual')
    throw new Error('V::' + JSON.stringify(out).slice(0, 1200))
  },
  function (app) {},
)
