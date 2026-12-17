/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA NA TELA: chama a rota do resumo e confere que ela grava o mesmo
 * numero do agregado. Mede o tempo. Termina sem throw.
 */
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
    const out = { http: 0, ms: 0, corpo: null, depois: {} }

    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/estoque-resumo?ano=2026&mes=12',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 280,
      })
      out.ms = new Date().getTime() - t
      out.http = r.statusCode
      try {
        out.corpo = r.json
      } catch (_) {
        out.corpo = String(r.body || '').slice(0, 200)
      }
    } catch (er) {
      out.http = -1
      out.corpo = String(er).slice(0, 80)
    }

    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      try {
        const rr = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '202612' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.depois[emp] = {
          v: Math.round((Number(rr.getFloat('valor')) || 0) * 100) / 100,
          i: rr.getInt('itens') || 0,
        }
      } catch (_) {
        out.depois[emp] = null
      }
    }

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'rota_resumo_ok' })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'rota_resumo_ok')
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[ROTA-RESUMO] http=' + out.http + ' ms=' + out.ms)
  },
  function (app) {},
)
