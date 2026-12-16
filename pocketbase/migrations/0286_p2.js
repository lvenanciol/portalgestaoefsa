/// <reference path="../pb_data/types.d.ts" />
/** PROVA (a2) — N3 de BOVINO com o custo da base. Só leitura. */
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
    const r = $http.send({
      url: pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100200&tipo=cmv',
      method: 'GET',
      headers: { Authorization: tok },
      timeout: 170,
    })
    const pr = (r.json && r.json.produtos) || []
    let f = 0
    let c = 0
    let cm = 0
    let q = 0
    for (const p of pr) {
      f += Number(p.faturamento_mes) || 0
      c += Number(p.custo_mes) || 0
      q += Number(p.qtd_mes) || 0
    }
    throw new Error(
      'P2::' +
        JSON.stringify({
          http: r.statusCode,
          n: pr.length,
          fat: Math.round(f * 100) / 100,
          cus: Math.round(c * 100) / 100,
          cmv: f ? Math.round((c / f) * 10000) / 100 : null,
          cus_medio: q ? Math.round((c / q) * 100) / 100 : null,
        }),
    )
  },
  function (app) {},
)
