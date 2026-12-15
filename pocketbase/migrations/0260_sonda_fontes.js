/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — o que a tela do CMV está somando? (15/12/2026)
 * =====================================================
 * Print do dono: card CMV = 48,37% (meu número medido ontem), rodapé do N1 =
 * 48,55%. E o N2 de HORTIFRUTI diz "91 subgrupos - R$ 9.118.797,03" — que é
 * MAIOR que o faturamento total da empresa. Nada disso fecha.
 *
 * Esta sonda separa as fontes:
 *   1) `grupo_metricas` (faturamento) por nivel e por empresa
 *   2) `cmv_grupo` (custo) por nivel e por empresa
 *   3) `produto_metricas` (origem primária) por empresa
 *
 * Se o total de `nivel=pai` for maior que o de `produto_metricas`, o problema
 * está na derivação. Se for igual, o problema está na SOMA da tela.
 *
 * SOMENTE LEITURA. Termina com `throw` de propósito (rollback).
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    const zero = function () {
      return { n: 0, fat: 0, cus: 0 }
    }

    /* ---------- 1) produto_metricas: a origem primária ---------- */
    const pm = zero()
    const pmEmp = {}
    let pg = 0
    while (pg < 80) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const f = Number(x.getFloat('fat')) || 0
        if (!(f > 0)) continue
        const c = Number(x.getFloat('custo')) || 0
        const ce = String(x.getInt('codemp'))
        pm.n++
        pm.fat += f
        pm.cus += c
        if (!pmEmp[ce]) pmEmp[ce] = zero()
        pmEmp[ce].n++
        pmEmp[ce].fat += f
        pmEmp[ce].cus += c
      }
      if (lote.length < 1000) break
      pg++
    }

    /* ---------- 2) grupo_metricas por nivel ---------- */
    const gm = { pai: zero(), filho: zero() }
    const gmEmp = {}
    pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "'",
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ni = String(x.getString('nivel'))
        if (!gm[ni]) gm[ni] = zero()
        const f = Number(x.getFloat('fat_mes')) || 0
        gm[ni].n++
        gm[ni].fat += f
        const ce = String(x.getInt('codemp'))
        const k = ce + '|' + ni
        if (!gmEmp[k]) gmEmp[k] = zero()
        gmEmp[k].n++
        gmEmp[k].fat += f
      }
      if (lote.length < 500) break
      pg++
    }

    /* ---------- 3) cmv_grupo por nivel ---------- */
    const cg = { pai: zero(), filho: zero() }
    const cgEmp = {}
    pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "'",
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ni = String(x.getString('nivel'))
        if (!cg[ni]) cg[ni] = zero()
        const c = Number(x.getFloat('custo_mes')) || 0
        cg[ni].n++
        cg[ni].cus += c
        const ce = String(x.getInt('codemp'))
        const k = ce + '|' + ni
        if (!cgEmp[k]) cgEmp[k] = zero()
        cgEmp[k].n++
        cgEmp[k].cus += c
      }
      if (lote.length < 500) break
      pg++
    }

    /* ---------- 4) comparação por empresa ---------- */
    const porEmp = []
    const emps = {}
    for (const k in pmEmp) emps[k] = 1
    for (const k in gmEmp) emps[k.split('|')[0]] = 1
    for (const k in cgEmp) emps[k.split('|')[0]] = 1
    for (const e in emps) {
      const p = pmEmp[e] || zero()
      const gp = gmEmp[e + '|pai'] || zero()
      const cp = cgEmp[e + '|pai'] || zero()
      const gf = gmEmp[e + '|filho'] || zero()
      const cf = cgEmp[e + '|filho'] || zero()
      porEmp.push({
        emp: e,
        prod_fat: Math.round(p.fat * 100) / 100,
        pai_fat: Math.round(gp.fat * 100) / 100,
        filho_fat: Math.round(gf.fat * 100) / 100,
        dif_pai_prod: Math.round((gp.fat - p.fat) * 100) / 100,
        prod_cus: Math.round(p.cus * 100) / 100,
        pai_cus: Math.round(cp.cus * 100) / 100,
        filho_cus: Math.round(cf.cus * 100) / 100,
        dif_cus: Math.round((cp.cus - p.cus) * 100) / 100,
      })
    }
    porEmp.sort(function (a, b) {
      return Number(a.emp) - Number(b.emp)
    })

    out.produto = {
      n: pm.n,
      fat: Math.round(pm.fat * 100) / 100,
      cus: Math.round(pm.cus * 100) / 100,
      pct: pm.fat ? Math.round((pm.cus / pm.fat) * 10000) / 100 : null,
    }
    out.grupo_pai = {
      n: gm.pai.n,
      fat: Math.round(gm.pai.fat * 100) / 100,
      pct_do_produto: pm.fat ? Math.round((gm.pai.fat / pm.fat) * 10000) / 100 : null,
    }
    out.grupo_filho = {
      n: gm.filho.n,
      fat: Math.round(gm.filho.fat * 100) / 100,
      pct_do_produto: pm.fat ? Math.round((gm.filho.fat / pm.fat) * 10000) / 100 : null,
    }
    out.cmv_pai = {
      n: cg.pai.n,
      cus: Math.round(cg.pai.cus * 100) / 100,
      pct: gm.pai.fat ? Math.round((cg.pai.cus / gm.pai.fat) * 10000) / 100 : null,
    }
    out.cmv_filho = {
      n: cg.filho.n,
      cus: Math.round(cg.filho.cus * 100) / 100,
      pct: gm.filho.fat ? Math.round((cg.filho.cus / gm.filho.fat) * 10000) / 100 : null,
    }
    out.por_empresa = porEmp

    throw new Error('FONTES::' + JSON.stringify(out))
  },
  function (app) {},
)
