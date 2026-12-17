/// <reference path="../pb_data/types.d.ts" />
/** Dispara /estoques para gerar o log do lote. Termina sem throw. */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    try {
      $http.send({
        url: pbUrl + '/backend/v1/casafruti/estoques?empresa=1&cobertura=0',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
    } catch (_) {}
  },
  function (app) {},
)
