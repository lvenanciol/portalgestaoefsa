/// <reference path="../pb_data/types.d.ts" />
/**
 * RECARGA DIRETA DO CD RJ — a rota `?custo=carga` nao trouxe os 716 pendentes.
 * Aqui eu chamo e GUARDO o que ela respondeu, para saber por que.
 * Termina sem throw (grava, nao pode dar rollback).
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

    let resp = ''
    let status = 0
    let ms = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=11&dias=1200&orcamento=55',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      ms = new Date().getTime() - t
      status = r.statusCode
      resp = String(JSON.stringify(r.json || {})).slice(0, 300)
    } catch (e) {
      resp = 'EXC ' + String(e).slice(0, 120)
    }

    /* guarda a resposta numa chave de cache para eu ler depois */
    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'diag_recarga_emp11',
        })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'diag_recarga_emp11')
      }
      rec.set('payload', JSON.stringify({ status: status, ms: ms, resp: resp }))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (e) {}

    console.log('[recarga11] status=' + status + ' ms=' + ms + ' resp=' + resp.slice(0, 200))
  },
  function (app) {},
)
