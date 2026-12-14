/// <reference path="../pb_data/types.d.ts" />
/**
 * REALINHA AS DUAS TABELAS DERIVADAS COM `produto_metricas` — 14/12/2026
 * ======================================================================
 * CAUSA DO "RESÍDUO DE R$ 658", PROVADA (sonda 0249):
 *   rota N1 devolve ........ custo 2.257.556,81   fat 5.736.969,91
 *   soma de produto_metricas  custo 2.256.898,86   fat 5.382.473,15
 *   diferença ................ R$ 657,95          R$ 354.496,76
 *
 * A rota N1 lê `casafruti_cmv_grupo` (custo) e `casafruti_grupo_metricas`
 * (faturamento). O N3 soma `produto_metricas`. Quando a loja 12 foi
 * recarregada hoje (`?prodmetricas=carga`, 0,74% → 48,67% de CMV), a origem
 * ficou correta e as DUAS derivadas continuaram com o valor antigo até seus
 * crons passarem na madrugada.
 *
 * Ou seja: o resíduo nunca foi erro de cálculo. É dado derivado defasado em
 * relação à recarga — o mesmo motivo pelo qual ele reaparece toda vez que
 * alguém recarrega uma loja fora do horário do cron.
 *
 * MIGRATION QUE GRAVA NÃO TERMINA COM `throw`: a tentativa anterior devolvia o
 * resumo por `throw` e o PocketBase faz ROLLBACK da migration inteira — nada
 * era gravado. Aqui só se registra no log.
 *
 * Idempotente: recalcula do zero a partir de `produto_metricas`.
 */
migrate(
  function (app) {
    const colCmv = app.findCollectionByNameOrId('casafruti_cmv_grupo')
    const colGru = app.findCollectionByNameOrId('casafruti_grupo_metricas')

    for (const per of ['202611', '202612']) {
      const accC = {}
      const accG = {}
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
        for (const x of lote) {
          const ce = x.getInt('codemp')
          /* loja sem faturamento no mês não compõe — regra do card */
          if (!(Number(x.getFloat('fat')) > 0)) continue
          const gf = x.getInt('codgrupo')
          const gp = x.getInt('codgrupai')

          for (const alvo of [
            { niv: 'filho', cod: gf },
            { niv: 'pai', cod: gp },
          ]) {
            if (alvo.cod === null || alvo.cod === undefined || alvo.cod === 0) continue
            const k = alvo.niv + '_' + ce + '_' + alvo.cod

            if (!accC[k]) {
              accC[k] = {
                niv: alvo.niv,
                ce: ce,
                cod: alvo.cod,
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
                fm: 0,
                faa: 0,
                fma: 0,
                qm: 0,
                qaa: 0,
                qma: 0,
                cm: 0,
                caa: 0,
                cma: 0,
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
            w.caa += Number(x.getFloat('cup_aa')) || 0
            w.cma += Number(x.getFloat('cup_ma')) || 0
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
                per +
                "' && codemp = " +
                z.ce +
                " && nivel = '" +
                z.niv +
                "' && codgrupo = " +
                z.cod,
            )
          } catch (_) {}
          const alvo = rec || new Record(colCmv)
          alvo.set('periodo', per)
          alvo.set('codemp', z.ce)
          alvo.set('nivel', z.niv)
          alvo.set('codgrupo', z.cod)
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
                per +
                "' && codemp = " +
                w.ce +
                " && nivel = '" +
                w.niv +
                "' && codgrupo = " +
                w.cod,
            )
          } catch (_) {}
          const alvo = rec || new Record(colGru)
          alvo.set('periodo', per)
          alvo.set('codemp', w.ce)
          alvo.set('nivel', w.niv)
          alvo.set('codgrupo', w.cod)
          alvo.set('fat_mes', Math.round(w.fm * 100) / 100)
          alvo.set('fat_aa', Math.round(w.faa * 100) / 100)
          alvo.set('fat_ma', Math.round(w.fma * 100) / 100)
          alvo.set('qtd_mes', Math.round(w.qm * 1000) / 1000)
          alvo.set('qtd_aa', Math.round(w.qaa * 1000) / 1000)
          alvo.set('qtd_ma', Math.round(w.qma * 1000) / 1000)
          alvo.set('cup_mes', Math.round(w.cm))
          alvo.set('cup_aa', Math.round(w.caa))
          alvo.set('cup_ma', Math.round(w.cma))
          app.save(alvo)
          nGru++
        } catch (_) {}
      }

      try {
        console.log(
          '[fix-derivadas] ' +
            per +
            ' cmv=' +
            nCmv +
            '/' +
            Object.keys(accC).length +
            ' grupo=' +
            nGru +
            '/' +
            Object.keys(accG).length,
        )
      } catch (_) {}
    }
  },
  function (app) {},
)
