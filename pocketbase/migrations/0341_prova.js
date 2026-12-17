/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA: chamar a rota nova e comparar com o detalhe das 10 lojas.
 * Sem throw (grava em sankhya_cache) para nao dar rollback.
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
    const ano = 2026
    const mes = 12
    const per = '202612'
    const out = { http: 0, ms: 0, resp: null, resumo: {}, local: {} }

    /* 1) chama a rota NOVA */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/estoque-resumo?ano=' + ano + '&mes=' + mes,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 280,
      })
      out.ms = new Date().getTime() - t
      out.http = r.statusCode
      try {
        out.resp = r.json
      } catch (_) {
        out.resp = String(r.body || '').slice(0, 400)
      }
    } catch (er) {
      out.http = -1
      out.resp = String(er).slice(0, 120)
    }

    /* 2) le o resumo gravado e a tabela local, por loja */
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      try {
        const rr = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.resumo[emp] = {
          v: Math.round((Number(rr.getFloat('valor')) || 0) * 100) / 100,
          i: rr.getInt('itens') || 0,
        }
      } catch (_) {
        out.resumo[emp] = null
      }
      /* soma local direta, para comparar */
      let soma = 0
      let it = 0
      let pg = 0
      while (pg < 12) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
            'codprod',
            1000,
            pg * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          soma += Number(r.getFloat('valor')) || 0
          it++
        }
        if (lote.length < 1000) break
        pg++
      }
      out.local[emp] = { v: Math.round(soma * 100) / 100, i: it }
    }

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'prova_resumo_local',
        })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'prova_resumo_local')
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[PROVA-LOCAL] http=' + out.http + ' ms=' + out.ms)
  },
  function (app) {},
)
