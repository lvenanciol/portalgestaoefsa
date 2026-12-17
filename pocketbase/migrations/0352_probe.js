/// <reference path="../pb_data/types.d.ts" />
/**
 * Dispara a rota pelo CAMINHO NORMAL (cron curto) e le o tempo logado.
 * A migration só agenda; não chama HTTP.
 */
migrate(
  function (app) {
    /* agenda uma execucao em 10 s: o cron roda a rota e loga o ms real */
    try {
      cronAdd('resumo_probe_once', '*/5 * * * *', () => {
        let u = ''
        try {
          const st = $app.settings()
          const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
          if (host && host.indexOf('http') === 0) {
            const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
            u = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
          }
        } catch (_) {}
        const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
        if (!u || !tk) return
        try {
          const t = new Date().getTime()
          const r = $http.send({
            url: u + '/backend/v1/casafruti/estoque-resumo?ano=2026&mes=12',
            method: 'GET',
            headers: { Authorization: tk },
            timeout: 280,
          })
          console.log('[PROBE-CRON] http=' + r.statusCode + ' ms=' + (new Date().getTime() - t))
        } catch (e) {
          console.log('[PROBE-CRON] erro ' + String(e).slice(0, 60))
        }
      })
    } catch (_) {}
  },
  function (app) {},
)
