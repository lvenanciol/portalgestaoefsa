/// <reference path="../pb_data/types.d.ts" />
/**
 * RE-ALINHA AS DERIVADAS APÓS AS 11 RECARGAS — 15/12/2026
 * =======================================================
 * Recarregar `produto_metricas` deixa `cmv_grupo` e `grupo_metricas`
 * defasados na hora: o N1 passa a divergir do N3. Este é o mesmo cálculo do
 * cron `casafruti_cmv_realinhar` (23:50 BRT), disparado agora.
 *
 * Inclui `qtd_mes` — que agora tem dado de verdade no produto.
 *
 * Sem `throw` no fim — migration que grava não pode lançar (rollback).
 */
migrate(
  function (app) {
    const colCmv = app.findCollectionByNameOrId('casafruti_cmv_grupo')
    const colGru = app.findCollectionByNameOrId('casafruti_grupo_metricas')
    const PER = '202612'

    const accC = {}
    const accG = {}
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
        const ce = x.getInt('codemp')
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const gf = x.getInt('codgrupo')
        const gp = x.getInt('codgrupai')

        for (const alvo of [
          { niv: 'filho', cod: gf, pai: gp },
          { niv: 'pai', cod: gp, pai: gp },
        ]) {
          if (alvo.cod === null || alvo.cod === undefined || alvo.cod === 0) continue
          const k = alvo.niv + '_' + ce + '_' + alvo.cod

          if (!accC[k]) {
            accC[k] = {
              niv: alvo.niv,
              ce: ce,
              cod: alvo.cod,
              pai: alvo.pai,
              cm: 0,
              caa: 0,
              cma: 0,
              qm: 0,
              qaa: 0,
              qma: 0,
            }
          }
          const z = accC[k]
          z.cm += Number(x.getFloat('custo')) || 0
          z.caa += Number(x.getFloat('custo_aa')) || 0
          z.cma += Number(x.getFloat('custo_ma')) || 0
          z.qm += Number(x.getFloat('qtd')) || 0
          z.qaa += Number(x.getFloat('qtd_aa')) || 0
          z.qma += Number(x.getFloat('qtd_ma')) || 0

          if (!accG[k]) {
            accG[k] = {
              niv: alvo.niv,
              ce: ce,
              cod: alvo.cod,
              pai: alvo.pai,
              fm: 0,
              faa: 0,
              fma: 0,
              qm: 0,
              qaa: 0,
              qma: 0,
              cm: 0,
            }
          }
          const w = accG[k]
          w.fm += Number(x.getFloat('fat')) || 0
          w.faa += Number(x.getFloat('fat_aa')) || 0
          w.fma += Number(x.getFloat('fat_ma')) || 0
          w.qm += Number(x.getFloat('qtd')) || 0
          w.qaa += Number(x.getFloat('qtd_aa')) || 0
          w.qma += Number(x.getFloat('qtd_ma')) || 0
          w.cm += Number(x.getFloat('cup')) || 0
        }
      }
      if (lote.length < 1000) break
      pg++
    }

    let nCmv = 0
    let nGru = 0
    for (const k in accC) {
      const z = accC[k]
      try {
        let rec = null
        try {
          rec = app.findFirstRecordByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" +
              PER +
              "' && codemp = " +
              z.ce +
              " && nivel = '" +
              z.niv +
              "' && codgrupo = " +
              z.cod,
          )
        } catch (_) {}
        const alvo = rec || new Record(colCmv)
        alvo.set('periodo', PER)
        alvo.set('codemp', z.ce)
        alvo.set('nivel', z.niv)
        alvo.set('codgrupo', z.cod)
        alvo.set('codgrupai', z.pai)
        alvo.set('custo_mes', Math.round(z.cm * 100) / 100)
        alvo.set('custo_aa', Math.round(z.caa * 100) / 100)
        alvo.set('custo_ma', Math.round(z.cma * 100) / 100)
        alvo.set('qtd_mes', Math.round(z.qm * 1000) / 1000)
        alvo.set('qtd_aa', Math.round(z.qaa * 1000) / 1000)
        alvo.set('qtd_ma', Math.round(z.qma * 1000) / 1000)
        alvo.set('fonte', 'produto_metricas (CUSSEMICM)')
        app.save(alvo)
        nCmv++
      } catch (_) {}
    }

    for (const k in accG) {
      const w = accG[k]
      try {
        let rec = null
        try {
          rec = app.findFirstRecordByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" +
              PER +
              "' && codemp = " +
              w.ce +
              " && nivel = '" +
              w.niv +
              "' && codgrupo = " +
              w.cod,
          )
        } catch (_) {}
        const alvo = rec || new Record(colGru)
        alvo.set('periodo', PER)
        alvo.set('codemp', w.ce)
        alvo.set('nivel', w.niv)
        alvo.set('codgrupo', w.cod)
        alvo.set('codgrupai', w.pai)
        alvo.set('fat_mes', Math.round(w.fm * 100) / 100)
        alvo.set('fat_aa', Math.round(w.faa * 100) / 100)
        alvo.set('fat_ma', Math.round(w.fma * 100) / 100)
        alvo.set('qtd_mes', Math.round(w.qm * 1000) / 1000)
        alvo.set('qtd_aa', Math.round(w.qaa * 1000) / 1000)
        alvo.set('qtd_ma', Math.round(w.qma * 1000) / 1000)
        alvo.set('cup_mes', Math.round(w.cm))
        app.save(alvo)
        nGru++
      } catch (_) {}
    }

    /* remove grupos sem origem (o "resíduo" que já apareceu antes) */
    let apagados = 0
    const todos = []
    let pgL = 0
    while (pgL < 60) {
      let loteL = []
      try {
        loteL = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "'",
          'id',
          500,
          pgL * 500,
        )
      } catch (_) {
        break
      }
      if (!loteL || !loteL.length) break
      for (const y of loteL) todos.push(y)
      if (loteL.length < 500) break
      pgL++
    }
    for (const y of todos) {
      const k = String(y.getString('nivel')) + '_' + y.getInt('codemp') + '_' + y.getInt('codgrupo')
      if (accC[k]) continue
      try {
        app.delete(y)
        apagados++
      } catch (_) {}
    }

    try {
      console.log('[realinha-15] cmv=' + nCmv + ' grupo=' + nGru + ' fantasmas=' + apagados)
    } catch (_) {}
  },
  function (app) {},
)
