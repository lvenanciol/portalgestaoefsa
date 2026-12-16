/// <reference path="../pb_data/types.d.ts" />
/** Confere a chave E mede a rota sem forcar. Só leitura. */
migrate(
  function (app) {
    const out = {}
    const chave = 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas'

    let rec = null
    try {
      rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      out.existe = true
      out.gerado_em = rec.getString('gerado_em')
      let g = {}
      try {
        g = JSON.parse(String(rec.getString('payload') || '{}'))
      } catch (_) {}
      out.tem_ok = g.ok === true
      out.grupos = (g.grupos || []).length
      out.payload_kb = Math.round(String(rec.getString('payload') || '').length / 1024)
      const s = String(rec.getString('gerado_em') || '').replace(' ', 'T')
      const ms = new Date(s).getTime()
      out.idade_min = isNaN(ms) ? 'NaN' : Math.round((Date.now() - ms) / 60000)
    } catch (e) {
      out.existe = false
      out.erro = String(e).slice(0, 60)
    }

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

    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const j = r.json || {}
      out.rota = {
        ms: new Date().getTime() - t,
        http: r.statusCode,
        grupos: (j.grupos || []).length,
        cacheHit: j.cache && j.cache.hit === true,
        idade: j.cache && j.cache.idade_min,
      }
    } catch (e) {
      out.rota = { erro: String(e).slice(0, 50) }
    }

    throw new Error('OK::' + JSON.stringify(out))
  },
  function (app) {},
)
