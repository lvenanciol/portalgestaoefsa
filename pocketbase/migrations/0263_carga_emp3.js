/// <reference path="../pb_data/types.d.ts" />
/** RECARREGA A LOJA 3 (correção qtd, 15/12/2026). Sem `throw` no fim. */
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
    if (!pbUrl || !tok) return

    const EMP = 3
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
          EMP +
          '&ano=2026&mes=12',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 400,
      })
      const d = r.json || {}
      try {
        console.log(
          '[recarga-emp' +
            EMP +
            '] HTTP ' +
            r.statusCode +
            ' produtos=' +
            (d.produtos_gravados || 0) +
            (d.erro ? ' erro=' + String(d.erro).slice(0, 70) : ''),
        )
      } catch (_) {}
    } catch (e) {
      try {
        console.log('[recarga-emp' + EMP + '] falhou: ' + String(e).slice(0, 110))
      } catch (_) {}
    }
  },
  function (app) {},
)
