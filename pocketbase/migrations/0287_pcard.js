/// <reference path="../pb_data/types.d.ts" />
/** PROVA (a) — card CMV com faturamento total. Só leitura. */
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
    const t0 = new Date().getTime()
    const r = $http.send({
      url: pbUrl + '/backend/v1/casafruti/desempenho?ano=2026&mes=12&forcar=1',
      method: 'GET',
      headers: { Authorization: tok },
      timeout: 170,
    })
    const k = (r.json && r.json.kpis) || {}
    throw new Error(
      'CARD::' +
        JSON.stringify({
          http: r.statusCode,
          ms: new Date().getTime() - t0,
          faturamento: k.faturamento,
          cmv_valor: k.cmv_valor,
          cmv_parcial: k.cmv_parcial,
          cmv_exato_lojas: k.cmv_exato_lojas,
          cmv_faltando: k.cmv_faltando,
        }),
    )
  },
  function (app) {},
)
