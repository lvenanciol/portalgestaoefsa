/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — PROVOCAR A ROTA E LER O ERRO DA LEITURA LOCAL (14/12/2026)
 * ==================================================================
 * Chama a rota e devolve o resultado. O log do hook dirá se a leitura local
 * falhou e por quê. Não altera nada. APAGAR DEPOIS.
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
    const out = {}
    try {
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      const d = r.json || {}
      const itens = d.grupos || d.itens || d.rows || []
      let fat = 0
      let cus = 0
      for (const g of itens) {
        fat += Number(g.faturamento_mes) || 0
        cus += Number(g.custo_mes) || 0
      }
      out.rota = {
        http: r.statusCode,
        grupos: itens.length,
        soma_fat: Math.round(fat * 100) / 100,
        soma_custo: Math.round(cus * 100) / 100,
        pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
      }
    } catch (e) {
      out.rota = { erro: String(e).slice(0, 120) }
    }

    /* leitura local direta, para comparar: funciona dentro da migration? */
    try {
      const lote = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612'",
        'id',
        1000,
        0,
      )
      out.leitura_local = { primeira_pagina: (lote || []).length }
    } catch (eL) {
      out.leitura_local = { erro: String(eL).slice(0, 160) }
    }

    throw new Error('SONDA_DIAG::' + JSON.stringify(out))
  },
  function (app) {},
)
