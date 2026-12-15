/// <reference path="../pb_data/types.d.ts" />
/** Chama a nuvem e o N1 para conferir % CMV e marcos. Leitura. */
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
    const out = {}

    /* 1) nuvem do N1 — deve trazer cmv_mes */
    try {
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 60,
      })
      const gs = (r.json && r.json.grupos) || []
      out.nuvem_N1 = {
        http: r.statusCode,
        grupos: gs.length,
        amostra: gs.slice(0, 5).map(function (g) {
          return {
            grupo: String(g.grupo || '').slice(0, 16),
            cmv_mes: g.cmv_mes,
            fat: g.faturamento_mes,
          }
        }),
      }
    } catch (e) {
      out.nuvem_N1 = { erro: String(e).slice(0, 90) }
    }

    /* 2) nuvem do N2 de MERCEARIA (o print mostrava 0 subgrupos) */
    try {
      const r2 = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=110000&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 60,
      })
      const g2 = (r2.json && r2.json.grupos) || []
      out.nuvem_N2_merc = {
        http: r2.statusCode,
        grupos: g2.length,
        amostra: g2.slice(0, 4).map(function (g) {
          return { grupo: String(g.grupo || '').slice(0, 20), cmv_mes: g.cmv_mes }
        }),
      }
    } catch (e) {
      out.nuvem_N2_merc = { erro: String(e).slice(0, 90) }
    }

    throw new Error('NUVEM::' + JSON.stringify(out))
  },
  function (app) {},
)
