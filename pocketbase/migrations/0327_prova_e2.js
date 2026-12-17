/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA da etapa 2 — PARIDADE entre o resumo e o detalhe.
 * Compara o `valor` que o resumo gravou por loja com a soma do detalhe
 * (estoques?empresa=N) na MESMA loja. E o criterio do dono: total no centavo.
 */
migrate(
  function (app) {
    const out = { lojas: [] }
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

    /* 1) roda o resumo (grava valor por loja com custo da base) */
    let stResumo = 0
    let msResumo = 0
    try {
      const t = new Date().getTime()
      const agora = new Date()
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/estoque-resumo-v2?ano=' +
          agora.getFullYear() +
          '&mes=' +
          (agora.getMonth() + 1) +
          '&tipo_estoque=inventario',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      msResumo = new Date().getTime() - t
      stResumo = r.statusCode
    } catch (e) {
      out.erroResumo = String(e).slice(0, 60)
    }
    out.resumo = { http: stResumo, ms: msResumo }

    /* 2) le o resumo gravado e compara com o detalhe de 2 lojas */
    const agora2 = new Date()
    const per = String(agora2.getFullYear()) + String(agora2.getMonth() + 1).padStart(2, '0')
    for (const emp of [1, 3]) {
      let valorResumo = null
      try {
        const reg = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        valorResumo = Number(reg.getFloat('valor')) || 0
      } catch (_) {}

      let valorDetalhe = null
      let itensDet = 0
      try {
        const r = $http.send({
          url: pbUrl + '/backend/v1/casafruti/estoques?empresa=' + emp + '&cobertura=0',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const j = r.json || {}
        itensDet = (j.itens || []).length
        let s = 0
        for (const it of j.itens || []) s += Number(it.valor_estoque) || 0
        valorDetalhe = Math.round(s * 100) / 100
      } catch (_) {}

      out.lojas.push({
        emp: emp,
        resumo: valorResumo,
        detalhe: valorDetalhe,
        itens_detalhe: itensDet,
        dif:
          valorResumo !== null && valorDetalhe !== null
            ? Math.round((valorResumo - valorDetalhe) * 100) / 100
            : null,
      })
    }

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
