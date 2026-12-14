/// <reference path="../pb_data/types.d.ts" />
/**
 * AS DUAS FONTES NO MESMO INSTANTE — 14/12/2026
 * =============================================
 * Medições anteriores se contradisseram porque cada uma leu um estado
 * diferente (e uma delas comparou por codgrupo, escondendo diferença por
 * loja). Aqui, no MESMO laço:
 *   · soma de custo_mes em cmv_grupo (nivel pai), somando TODAS as lojas
 *   · soma de custo em produto_metricas (fat > 0)
 * e mostro a diferença por LOJA, não por grupo.
 *
 * A pista: a rota soma R$ 658,30 a mais. Se a diferença aparecer só em
 * algumas lojas, o problema é de dado numa loja específica.
 */
migrate(
  function (app) {
    const PER = '202612'

    /* (1) cmv_grupo, nivel pai, por loja */
    const cmvPorLoja = {}
    let cmvTotal = 0
    let pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const y of lote) {
        if (String(y.getString('nivel')) !== 'pai') continue
        const ce = String(y.getInt('codemp'))
        const c = Number(y.getFloat('custo_mes')) || 0
        cmvPorLoja[ce] = (cmvPorLoja[ce] || 0) + c
        cmvTotal += c
      }
      if (lote.length < 1000) break
      pg++
    }

    /* (2) produto_metricas, por loja (fat > 0) */
    const prodPorLoja = {}
    let prodTotal = 0
    let pg2 = 0
    while (pg2 < 60) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg2 * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote2 || !lote2.length) break
      for (const x of lote2) {
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const ce = String(x.getInt('codemp'))
        const c = Number(x.getFloat('custo')) || 0
        prodPorLoja[ce] = (prodPorLoja[ce] || 0) + c
        prodTotal += c
      }
      if (lote2.length < 1000) break
      pg2++
    }

    const difPorLoja = []
    const todas = {}
    for (const k in cmvPorLoja) todas[k] = true
    for (const k in prodPorLoja) todas[k] = true
    for (const k in todas) {
      const a = Math.round((cmvPorLoja[k] || 0) * 100) / 100
      const b = Math.round((prodPorLoja[k] || 0) * 100) / 100
      const d = Math.round((a - b) * 100) / 100
      if (Math.abs(d) > 0.005) difPorLoja.push({ loja: Number(k), cmv: a, produto: b, dif: d })
    }

    throw new Error(
      'MESMO_INSTANTE::' +
        JSON.stringify({
          cmv_grupo_pai: Math.round(cmvTotal * 100) / 100,
          produto_metricas: Math.round(prodTotal * 100) / 100,
          diferenca_total: Math.round((cmvTotal - prodTotal) * 100) / 100,
          lojas_com_diferenca: difPorLoja,
        }),
    )
  },
  function (app) {},
)
