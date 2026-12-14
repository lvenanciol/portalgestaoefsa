/// <reference path="../pb_data/types.d.ts" />
/** PROVA FINAL — resíduo N1 × N3, dez/2026. Temporária. */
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
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=' +
            niv +
            '&tipo=cmv&forcar=1',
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
        out['N1_' + niv] = {
          n: itens.length,
          fat: Math.round(fat * 100) / 100,
          custo: Math.round(cus * 100) / 100,
          pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {
        out['N1_' + niv] = { erro: String(e).slice(0, 90) }
      }
    }

    let fat3 = 0
    let cus3 = 0
    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const f = Number(x.getFloat('fat')) || 0
        if (!(f > 0)) continue
        fat3 += f
        cus3 += Number(x.getFloat('custo')) || 0
      }
      if (lote.length < 1000) break
      pg++
    }
    out.N3 = {
      fat: Math.round(fat3 * 100) / 100,
      custo: Math.round(cus3 * 100) / 100,
      pct: fat3 ? Math.round((cus3 / fat3) * 10000) / 100 : null,
    }
    if (out.N1_pai && out.N1_pai.custo !== undefined) {
      out.dif_pai = Math.round((out.N1_pai.custo - out.N3.custo) * 100) / 100
      out.dif_pai_fat = Math.round((out.N1_pai.fat - out.N3.fat) * 100) / 100
    }

    throw new Error('RESIDUO_FINAL::' + JSON.stringify(out))
  },
  function (app) {},
)
