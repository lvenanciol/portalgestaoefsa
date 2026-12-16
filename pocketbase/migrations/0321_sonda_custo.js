/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 27 — ORIGENS DE CUSTO (item e) e a CADEIA produto->subgrupo->grupo->loja.
 * Verifica se as derivadas batem com a soma do produto (itens b, c, d).
 */
migrate(
  function (app) {
    const out = { origens: {}, cadeia: {} }

    /* 1) o que cada coleção de custo guarda */
    const cols = [
      'casafruti_custo',
      'casafruti_produto_metricas',
      'casafruti_grupo_metricas',
      'casafruti_cmv_grupo',
    ]
    for (const c of cols) {
      try {
        out.origens[c] = {
          total: app.countRecords(c),
          campos_custo: app
            .findCollectionByNameOrId(c)
            .fields.map(function (f) {
              return f.name
            })
            .filter(function (n) {
              return /custo|cmv|cis|med/i.test(n)
            }),
        }
      } catch (e) {
        out.origens[c] = 'ausente'
      }
    }

    /* 2) CADEIA: produto -> subgrupo -> grupo -> loja (periodo 202612) */
    const per = '202612'
    const porSub = {}
    const porGrupo = {}
    const porLoja = {}
    let totFat = 0
    let totCusto = 0
    let lidos = 0
    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const fat = Number(r.getFloat('fat')) || 0
        if (!(fat > 0)) continue
        const cu = Number(r.getFloat('custo')) || 0
        const ce = r.getInt('codemp')
        const cg = String(r.getInt('codgrupo'))
        const cp = String(r.getInt('codgrupai'))
        lidos++
        totFat += fat
        totCusto += cu
        porLoja['e' + ce] = porLoja['e' + ce] || { f: 0, c: 0 }
        porLoja['e' + ce].f += fat
        porLoja['e' + ce].c += cu
        porSub[cg] = porSub[cg] || { f: 0, c: 0 }
        porSub[cg].f += fat
        porSub[cg].c += cu
        porGrupo[cp] = porGrupo[cp] || { f: 0, c: 0 }
        porGrupo[cp].f += fat
        porGrupo[cp].c += cu
      }
      if (lote.length < 1000) break
      pg++
    }
    out.cadeia.produto = {
      lidos: lidos,
      fat: Math.round(totFat * 100) / 100,
      custo: Math.round(totCusto * 100) / 100,
      cmv: totFat ? Math.round((totCusto / totFat) * 10000) / 100 : 0,
    }
    out.cadeia.subgrupos = Object.keys(porSub).length
    out.cadeia.grupos = Object.keys(porGrupo).length
    out.cadeia.lojas = Object.keys(porLoja).length

    /* 3) a soma dos 4 niveis fecha? */
    const somaSubF = Object.keys(porSub).reduce(function (a, k) {
      return a + porSub[k].f
    }, 0)
    const somaGrpF = Object.keys(porGrupo).reduce(function (a, k) {
      return a + porGrupo[k].f
    }, 0)
    const somaLojF = Object.keys(porLoja).reduce(function (a, k) {
      return a + porLoja[k].f
    }, 0)
    out.cadeia.fecha = {
      sub_vs_prod: Math.round(Math.abs(somaSubF - totFat) * 100) / 100,
      grupo_vs_prod: Math.round(Math.abs(somaGrpF - totFat) * 100) / 100,
      loja_vs_prod: Math.round(Math.abs(somaLojF - totFat) * 100) / 100,
    }

    throw new Error('S27::' + JSON.stringify(out))
  },
  function (app) {},
)
