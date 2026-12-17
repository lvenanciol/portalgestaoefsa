/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA GRADE9 — soma fat_aa por loja (nivel pai) e compara com o que a
 * correcao antiga gravava (primeira linha). SO LEITURA.
 * E apaga o cache des10 para o card recalcular com a soma certa.
 */
migrate(
  function (app) {
    const per = '202612'
    const acc = {}
    try {
      let pg = 0
      while (pg < 8) {
        const lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "' && nivel = 'pai'",
          'codemp',
          500,
          pg * 500,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const ce = String(r.getInt('codemp'))
          if (!acc[ce]) acc[ce] = { n: 0, somaAA: 0, somaMes: 0, primeiro: -1, ultimo: 0 }
          const aa = r.getFloat('fat_aa') || 0
          acc[ce].n++
          acc[ce].somaAA += aa
          acc[ce].somaMes += r.getFloat('fat_mes') || 0
          if (acc[ce].primeiro < 0) acc[ce].primeiro = aa
          acc[ce].ultimo = aa
        }
        if (lote.length < 500) break
        pg++
      }
    } catch (e) {
      console.log('erro: ' + String(e).slice(0, 90))
    }
    const linhas = []
    let tot = 0
    for (const k of Object.keys(acc).sort(function (a, b) {
      return Number(a) - Number(b)
    })) {
      linhas.push({
        loja: k,
        n: acc[k].n,
        soma_aa: Math.round(acc[k].somaAA * 100) / 100,
        mes: Math.round(acc[k].somaMes * 100) / 100,
        primeira: Math.round(acc[k].primeiro * 100) / 100,
      })
      tot += acc[k].somaAA
    }
    /* limpa o cache para o card recalcular */
    const apagados = []
    for (const c of ['casafruti_des10_2026_12_todas', 'casafruti_des10_2026_11_todas']) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: c })
        if (r) {
          app.delete(r)
          apagados.push(c)
        }
      } catch (_) {}
    }
    console.log('[grade9] cache apagado: ' + apagados.join(', '))
    throw new Error(
      'G9::' +
        JSON.stringify({
          total_aa: Math.round(tot * 100) / 100,
          lojas: linhas,
          cache_apagado: apagados.length,
        }),
    )
  },
  function (app) {},
)
