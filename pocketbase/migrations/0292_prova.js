/// <reference path="../pb_data/types.d.ts" />
/** PROVA — depois do realinhamento. Só leitura. */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    /* o resultado do realinhamento */
    try {
      const c = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'realinha_202612_resultado',
      })
      out.realinha = JSON.parse(c.getString('payload') || '{}')
    } catch (e) {
      out.realinha = 'erro ' + String(e).slice(0, 50)
    }

    /* AVES: o N2 agora */
    try {
      const l = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100100",
        '',
        20,
        0,
      )
      let fat = 0
      let n = 0
      for (const r of l) {
        fat += Number(r.getFloat('fat_mes')) || 0
        n++
      }
      const lc = app.findRecordsByFilter(
        'casafruti_cmv_grupo',
        "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100100",
        '',
        20,
        0,
      )
      let cus = 0
      for (const r of lc) cus += Number(r.getFloat('custo_mes')) || 0
      out.aves = {
        linhas: n,
        fat: Math.round(fat * 100) / 100,
        cus: Math.round(cus * 100) / 100,
        cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        esperado_produto: 198927.12,
      }
    } catch (e) {
      out.aves = 'erro ' + String(e).slice(0, 60)
    }

    /* N1 consolidado: soma dos pais */
    try {
      let fat = 0
      let pg = 0
      while (pg < 5) {
        const l = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          '',
          1000,
          pg * 1000,
        )
        if (!l || !l.length) break
        for (const r of l) fat += Number(r.getFloat('fat_mes')) || 0
        if (l.length < 1000) break
        pg++
      }
      let cus = 0
      pg = 0
      while (pg < 5) {
        const l = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          '',
          1000,
          pg * 1000,
        )
        if (!l || !l.length) break
        for (const r of l) cus += Number(r.getFloat('custo_mes')) || 0
        if (l.length < 1000) break
        pg++
      }
      out.n1 = {
        fat: Math.round(fat * 100) / 100,
        cus: Math.round(cus * 100) / 100,
        cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
      }
    } catch (e) {
      out.n1 = 'erro'
    }

    throw new Error('PV::' + JSON.stringify(out))
  },
  function (app) {},
)
