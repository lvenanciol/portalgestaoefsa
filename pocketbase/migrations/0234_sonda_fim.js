/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — PROVA FINAL: N1 = N2 = N3? (14/12/2026)
 * ==============================================
 * Chama a rota nos dois níveis (pai e filho) e também o nível 3, e compara o
 * % CMV com o que sai de `produto_metricas`. Não altera nada. APAGAR DEPOIS.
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

    for (const niv of ['pai', 'filho']) {
      try {
        let url =
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=' +
          niv +
          '&tipo=cmv&forcar=1'
        if (niv === 'filho') url += '&pai=10000'
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const d = r.json || {}
        const itens = d.grupos || d.itens || d.rows || []
        let fat = 0
        let cus = 0
        for (const g of itens) {
          fat += Number(g.faturamento_mes) || 0
          cus += Number(g.custo_mes) || 0
        }
        out[niv] = {
          http: r.statusCode,
          grupos: itens.length,
          fat: Math.round(fat * 100) / 100,
          custo: Math.round(cus * 100) / 100,
          pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {
        out[niv] = { erro: String(e).slice(0, 90) }
      }
    }

    /* N3: soma direta de produto_metricas — a origem primária */
    try {
      let c = 0
      let f = 0
      let pg = 0
      while (pg < 60) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612'",
          'id',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const x of lote) {
          c += Number(x.getFloat('custo')) || 0
          f += Number(x.getFloat('fat')) || 0
        }
        if (lote.length < 1000) break
        pg++
      }
      out.N3 = {
        fat: Math.round(f * 100) / 100,
        custo: Math.round(c * 100) / 100,
        pct: f ? Math.round((c / f) * 10000) / 100 : null,
      }
    } catch (e) {
      out.N3 = { erro: String(e).slice(0, 90) }
    }

    throw new Error('SONDA_FIM::' + JSON.stringify(out))
  },
  function (app) {},
)
