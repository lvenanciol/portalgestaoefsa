/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA DE MEDIÇÃO — CMV: card × N1 × N2 × N3 (16/12/2026)
 * ========================================================
 * SOMENTE LEITURA. Não grava nada. Devolve o retrato no erro.
 *
 * ARMADILHA DO JSVM: `$app` NÃO existe dentro de função aninhada — dá
 * "ReferenceError: $app is not defined". Por isso `app` vai como PARÂMETRO
 * em todas as funções auxiliares.
 */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    const soma = function (app, tabela, filtro, campoFat, campoCus) {
      let fat = 0
      let cus = 0
      let n = 0
      let pg = 0
      try {
        while (pg < 120) {
          const lote = app.findRecordsByFilter(tabela, filtro, '', 1000, pg * 1000)
          if (!lote || !lote.length) break
          for (const r of lote) {
            fat += Number(r.getFloat(campoFat)) || 0
            if (campoCus) cus += Number(r.getFloat(campoCus)) || 0
            n++
          }
          if (lote.length < 1000) break
          pg++
        }
      } catch (e) {
        return { erro: String(e).slice(0, 80), n: n }
      }
      return {
        n: n,
        fat: Math.round(fat * 100) / 100,
        cus: Math.round(cus * 100) / 100,
        cmv: fat > 0 ? Math.round((cus / fat) * 10000) / 100 : null,
      }
    }

    const t0 = new Date().getTime()

    out.produto_total = soma(
      app,
      'casafruti_produto_metricas',
      "periodo = '" + PER + "'",
      'fat',
      'custo',
    )
    out.msProduto = new Date().getTime() - t0

    out.grupo_pai = soma(
      app,
      'casafruti_grupo_metricas',
      "periodo = '" + PER + "' && nivel = 'pai'",
      'fat_mes',
      null,
    )

    out.cmv_pai = soma(
      app,
      'casafruti_cmv_grupo',
      "periodo = '" + PER + "' && nivel = 'pai'",
      'custo_mes',
      null,
    )

    /* HORTIFRUTI (10000): N1 vs N2 vs N3 */
    out.horti_n1_fat = soma(
      app,
      'casafruti_grupo_metricas',
      "periodo = '" + PER + "' && nivel = 'pai' && codgrupo = 10000",
      'fat_mes',
      null,
    )
    out.horti_n1_cus = soma(
      app,
      'casafruti_cmv_grupo',
      "periodo = '" + PER + "' && nivel = 'pai' && codgrupo = 10000",
      'custo_mes',
      null,
    )
    out.horti_n2_fat = soma(
      app,
      'casafruti_grupo_metricas',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
      'fat_mes',
      null,
    )
    out.horti_n2_cus = soma(
      app,
      'casafruti_cmv_grupo',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
      'custo_mes',
      null,
    )
    out.horti_n3 = soma(
      app,
      'casafruti_produto_metricas',
      "periodo = '" + PER + "' && codgrupai = 10000",
      'fat',
      'custo',
    )

    /* BOVINO (100200): N2 vs N3 */
    out.bovino_n2_fat = soma(
      app,
      'casafruti_grupo_metricas',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100200",
      'fat_mes',
      null,
    )
    out.bovino_n2_cus = soma(
      app,
      'casafruti_cmv_grupo',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100200",
      'custo_mes',
      null,
    )
    out.bovino_n3 = soma(
      app,
      'casafruti_produto_metricas',
      "periodo = '" + PER + "' && codgrupo = 100200",
      'fat',
      'custo',
    )

    out.bebidas_n3 = soma(
      app,
      'casafruti_produto_metricas',
      "periodo = '" + PER + "' && codgrupo = 110100",
      'fat',
      'custo',
    )

    /* fuso/atualização do dado */
    try {
      const ult = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + PER + "'",
        '-updated',
        1,
        0,
      )
      if (ult && ult.length) out.ultimo_updated = String(ult[0].getString('updated'))
    } catch (e) {
      out.ultimo_updated = 'erro'
    }
    try {
      const ult2 = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'pai'",
        '-updated',
        1,
        0,
      )
      if (ult2 && ult2.length) out.grupo_ultimo_updated = String(ult2[0].getString('updated'))
    } catch (e) {}

    out.msTotal = new Date().getTime() - t0
    throw new Error('SONDA::' + JSON.stringify(out))
  },
  function (app) {},
)
