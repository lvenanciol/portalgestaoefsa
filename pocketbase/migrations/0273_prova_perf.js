/// <reference path="../pb_data/types.d.ts" />
/** PROVA — tempo da rota do N1 depois da otimização (15/12/2026). Leitura só. */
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
    if (!pbUrl || !tok) throw new Error('PERF::{"erro":"sem host/token"}')

    const out = {}
    const testar = function (nome, qs) {
      const t0 = new Date().getTime()
      try {
        const r = $http.send({
          url: pbUrl + '/backend/v1/casafruti/grupos-arvore?' + qs,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const gs = (r.json && r.json.grupos) || []
        out[nome] = {
          ms: new Date().getTime() - t0,
          http: r.statusCode,
          grupos: gs.length,
          erro: r.json && r.json.erro ? String(r.json.erro).slice(0, 80) : null,
        }
        if (gs.length && nome === 'N1_cmv') {
          let inf = 0
          for (const g of gs) {
            for (const k in g) {
              const v = g[k]
              if (typeof v === 'number' && (!isFinite(v) || isNaN(v))) {
                inf++
                break
              }
            }
          }
          out[nome].nao_finitos = inf
          let fat = 0
          let cus = 0
          for (const g of gs) {
            fat += Number(g.faturamento_mes) || 0
            cus += Number(g.custo_mes) || 0
          }
          out[nome].fat = Math.round(fat * 100) / 100
          out[nome].custo = Math.round(cus * 100) / 100
          out[nome].pct = fat ? Math.round((cus / fat) * 10000) / 100 : null
        }
      } catch (e) {
        out[nome] = { ms: new Date().getTime() - t0, erro: String(e).slice(0, 90) }
      }
    }

    testar('N1_cmv', 'ano=2026&mes=12&nivel=pai&tipo=cmv')
    testar('N1_fat', 'ano=2026&mes=12&nivel=pai&tipo=faturamento')

    throw new Error('PERF::' + JSON.stringify(out))
  },
  function (app) {},
)
