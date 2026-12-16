/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 24 — PROVA do A+B+C: varejo/canais sem forcar responde do cache.
 * Compara o custo de hoje (12 chamadas forçadas) com o de agora (cache).
 */
migrate(
  function (app) {
    const out = { rodadas: [] }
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

    /* exatamente o que o cron passa a fazer: sem forcar, mes corrente */
    const urls = [
      ['canais dez faturamento', '/backend/v1/varejo/canais?ano=2026&mes=12&metrica=faturamento'],
      ['canais dez cmv', '/backend/v1/varejo/canais?ano=2026&mes=12&metrica=cmv'],
      ['canais dez quantidade', '/backend/v1/varejo/canais?ano=2026&mes=12&metrica=quantidade'],
      ['quebra dez', '/backend/v1/varejo/quebra?ano=2026&mes=12'],
    ]
    let total = 0
    for (const u of urls) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: pbUrl + u[1],
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 150,
        })
        const ms = new Date().getTime() - t
        total += ms
        const j = r.json || {}
        out.rodadas.push({
          o: u[0],
          ms: ms,
          cache: j.do_cache === true,
          http: r.statusCode,
        })
      } catch (e) {
        out.rodadas.push({ o: u[0], erro: String(e).slice(0, 40) })
      }
    }
    out.total_ms = total
    throw new Error('S24::' + JSON.stringify(out))
  },
  function (app) {},
)
