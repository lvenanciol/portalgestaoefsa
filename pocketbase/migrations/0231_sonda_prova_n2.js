/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — PROVAR QUE A AGREGAÇÃO N2<N3 LIGOU (14/12/2026)
 * ======================================================
 * Chama a própria rota `grupos-arvore` (nível pai, tipo cmv) e devolve o
 * `% CMV` que ela montou, junto com o log `[arv] fonte unica produto_metricas`
 * que antes saía sempre `grupos=0`.
 *
 * Não altera nada. APAGAR DEPOIS DE LER.
 */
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
    if (!pbUrl || !tok) throw new Error('SONDA_N2::sem host/token')

    for (const tipo of ['cmv', 'faturamento']) {
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=' +
            tipo +
            '&forcar=1',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 180,
        })
        const d = r.json || {}
        const itens = d.grupos || d.itens || d.rows || []
        let fat = 0
        let cus = 0
        for (const g of itens) {
          fat += Number(g.faturamento_mes) || 0
          cus += Number(g.custo_mes) || 0
        }
        out[tipo] = {
          http: r.statusCode,
          grupos: itens.length,
          soma_fat: Math.round(fat * 100) / 100,
          soma_custo: Math.round(cus * 100) / 100,
          pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {
        out[tipo] = { erro: String(e).slice(0, 90) }
      }
    }
    throw new Error('SONDA_N2::' + JSON.stringify(out))
  },
  function (app) {},
)
