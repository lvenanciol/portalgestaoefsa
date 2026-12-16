/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA — a rota /desempenho grava o progresso real quando `&progresso=1`.
 * Chama uma vez e lê a chave ao final. Termina sem throw (nao precisa rollback).
 */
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

    let ms = 0
    let http = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/desempenho?ano=2026&mes=12&forcar=1&progresso=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      ms = new Date().getTime() - t
      http = r.statusCode
    } catch (e) {}

    /* a chave de progresso deve existir com pct e etapa */
    let prog = null
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des_prog_2026_12',
      })
      prog = String(rec.getString('payload') || '')
    } catch (_) {}

    console.log('[PROVA-PROG] http=' + http + ' ms=' + ms + ' progresso=' + String(prog))
  },
  function (app) {},
)
