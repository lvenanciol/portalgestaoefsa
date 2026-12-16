/// <reference path="../pb_data/types.d.ts" />
/** SONDA 6 — as TRÊS fontes de CMV do consolidado e a idade do cache do card. */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    /* 1) cache do card */
    try {
      const c = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des9_2026_12_todas',
      })
      if (c) {
        const g = JSON.parse(c.getString('payload') || '{}')
        out.cache_card = {
          gerado_em: c.getString('gerado_em'),
          idade_min: Math.round(
            (Date.now() - new Date(c.getString('gerado_em') || 0).getTime()) / 60000,
          ),
          cmv_pct: g.cmv_pct !== undefined ? g.cmv_pct : g.cmv,
          tem: Object.keys(g).slice(0, 14),
        }
      } else {
        out.cache_card = 'sem registro des9'
      }
    } catch (e) {
      out.cache_card = 'erro ' + String(e).slice(0, 60)
    }

    /* 2) o que a tabela de lojas usa: produto_metricas por codemp */
    try {
      let pg = 0
      const porEmp = {}
      while (pg < 60) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          '',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const e = r.getInt('codemp')
          if (!porEmp[e]) porEmp[e] = { fat: 0, cus: 0, n: 0 }
          porEmp[e].fat += Number(r.getFloat('fat')) || 0
          porEmp[e].cus += Number(r.getFloat('custo')) || 0
          porEmp[e].n++
        }
        if (lote.length < 1000) break
        pg++
      }
      let fatT = 0
      let cusT = 0
      const linhas = []
      for (const e in porEmp) {
        const x = porEmp[e]
        fatT += x.fat
        cusT += x.cus
        linhas.push({
          emp: Number(e),
          fat: Math.round(x.fat * 100) / 100,
          cus: Math.round(x.cus * 100) / 100,
          cmv: x.fat ? Math.round((x.cus / x.fat) * 10000) / 100 : null,
        })
      }
      linhas.sort(function (a, b) {
        return a.emp - b.emp
      })
      out.por_loja = linhas
      out.total_produto_metricas = {
        fat: Math.round(fatT * 100) / 100,
        cus: Math.round(cusT * 100) / 100,
        cmv: fatT ? Math.round((cusT / fatT) * 10000) / 100 : null,
      }
    } catch (e) {
      out.por_loja = 'erro ' + String(e).slice(0, 70)
    }

    /* 3) SOMA DAS LINHAS DE grupo_metricas pai = deve ser o mesmo total */
    try {
      let fat = 0
      let pg = 0
      while (pg < 5) {
        const lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          '',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const r of lote) fat += Number(r.getFloat('fat_mes')) || 0
        if (lote.length < 1000) break
        pg++
      }
      out.grupo_pai_fat = Math.round(fat * 100) / 100
    } catch (e) {}

    /* 4) custo de cmv_grupo pai */
    try {
      let cus = 0
      let pg = 0
      while (pg < 5) {
        const lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          '',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const r of lote) cus += Number(r.getFloat('custo_mes')) || 0
        if (lote.length < 1000) break
        pg++
      }
      out.cmv_grupo_pai_cus = Math.round(cus * 100) / 100
    } catch (e) {}

    throw new Error('SONDA6::' + JSON.stringify(out))
  },
  function (app) {},
)
