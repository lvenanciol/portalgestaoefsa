/// <reference path="../pb_data/types.d.ts" />
/**
 * DISPARA A RECARGA DA LOJA 8 — 14/12/2026
 * ========================================
 * A loja 8 está com 0,28% dos produtos com custo (0,33% de CMV) e o dado é de
 * 06/12. A correção do hook (v0.0.2148) só vale para loja recarregada.
 *
 * O cron `casafruti_prodmetricas_retomar` (02:20 UTC) faz uma por noite. Aqui
 * disparo a primeira AGORA, para não deixar o dono esperando a madrugada —
 * e para provar que o caminho funciona com a correção aplicada.
 *
 * NÃO termina com `throw`: migration que grava não pode lançar erro (o
 * PocketBase faz rollback). Só registra no log.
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
    if (!pbUrl || !tok) {
      try {
        console.log('[carga-emp8] sem host interno ou token')
      } catch (_) {}
      return
    }

    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=8&ano=2026&mes=12',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 400,
      })
      const d = r.json || {}
      try {
        console.log(
          '[carga-emp8] HTTP ' +
            r.statusCode +
            ' produtos=' +
            (d.produtos_gravados || 0) +
            ' grupos=' +
            (d.grupos_derivados || 0) +
            (d.erro ? ' erro=' + String(d.erro).slice(0, 80) : ''),
        )
      } catch (_) {}
    } catch (e) {
      try {
        console.log('[carga-emp8] falhou: ' + String(e).slice(0, 120))
      } catch (_) {}
    }
  },
  function (app) {},
)
