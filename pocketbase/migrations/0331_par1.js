/// <reference path="../pb_data/types.d.ts" />
/**
 * PARIDADE — passo 1: roda o resumo e guarda o resultado por loja.
 * Termina sem throw (grava, nao pode dar rollback).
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
    const agora = new Date()
    const ano = agora.getFullYear()
    const mes = agora.getMonth() + 1

    let http = 0
    let ms = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/estoque-resumo-v2?ano=' +
          ano +
          '&mes=' +
          mes +
          '&tipo_estoque=inventario',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 280,
      })
      ms = new Date().getTime() - t
      http = r.statusCode
    } catch (e) {
      http = -1
    }

    /* guarda o que ficou gravado no resumo */
    const per = String(ano) + String(mes).padStart(2, '0')
    const linhas = {}
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      try {
        const rec = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        linhas[emp] = {
          valor: Number(rec.getFloat('valor')) || 0,
          itens: rec.getInt('itens') || 0,
          sem: rec.getInt('linhas_sem_custo') || 0,
        }
      } catch (_) {
        linhas[emp] = null
      }
    }

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'paridade_resumo_estoque',
        })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'paridade_resumo_estoque')
      }
      rec.set('payload', JSON.stringify({ http: http, ms: ms, per: per, lojas: linhas }))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}

    console.log('[PARIDADE-1] http=' + http + ' ms=' + ms + ' per=' + per)
  },
  function (app) {},
)
