/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DE RUNTIME — passo 1: chama a rota e GUARDA o resultado.
 * Sem throw (migration que grava nao pode terminar com erro).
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
          timeout: 120,
        })
        let corpo = null
        try {
          corpo = r.json
        } catch (_) {
          corpo = String(r.body || '').slice(0, 120)
        }
        out[rotulo] = { http: r.statusCode, ms: new Date().getTime() - t, corpo: corpo }
      } catch (e) {
        out[rotulo] = { http: -1, erro: String(e).slice(0, 80) }
      }
    }
    chamar('inventario', 'ano=2026&mes=12')
    chamar('atual', 'ano=2026&mes=12&tipo_estoque=atual')
    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'rt_probe' })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'rt_probe')
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[RT] ' + JSON.stringify(out).slice(0, 400))
  },
  function (app) {},
)
