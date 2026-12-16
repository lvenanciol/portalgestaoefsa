/// <reference path="../pb_data/types.d.ts" />
/** SONDA 5 — rodapé do N2 reconstruído. Só leitura. */
migrate(
  function (app) {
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
    const out = {}
    const B = pbUrl + '/backend/v1/casafruti'

    const r = $http.send({
      url: B + '/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv',
      method: 'GET',
      headers: { Authorization: tok },
      timeout: 120,
    })
    const j = r.json || {}
    const gs = j.grupos || []
    out.linhas = gs.map(function (g) {
      return {
        n: String(g.grupo || '').slice(0, 10),
        fat: Math.round((Number(g.faturamento_mes) || 0) * 100) / 100,
        cus: Math.round((Number(g.custo_mes) || 0) * 100) / 100,
        cmv: g.cmv_mes,
      }
    })
    let fatT = 0
    let cusRecon = 0
    let cusReal = 0
    for (const g of gs) {
      const f = Number(g.faturamento_mes) || 0
      fatT += f
      cusRecon += f * ((Number(g.cmv_mes) || 0) / 100)
      cusReal += Number(g.custo_mes) || 0
    }
    out.rodape = {
      fat: Math.round(fatT * 100) / 100,
      cus_reconstruido: Math.round(cusRecon * 100) / 100,
      cus_real: Math.round(cusReal * 100) / 100,
      cmv_reconstruido: fatT ? Math.round((cusRecon / fatT) * 10000) / 100 : null,
      cmv_real: fatT ? Math.round((cusReal / fatT) * 10000) / 100 : null,
      total_rota: j.total || null,
    }
    throw new Error('SONDA5::' + JSON.stringify(out))
  },
  function (app) {},
)
