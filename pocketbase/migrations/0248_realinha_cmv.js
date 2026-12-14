/// <reference path="../pb_data/types.d.ts" />
/**
 * REALINHA `casafruti_cmv_grupo` COM `produto_metricas` — 14/12/2026
 * ================================================================
 * MEDIDO (sonda 0248, dez/2026):
 *   N3 (soma de produto_metricas)   custo 2.107.988,76
 *   N1 (cmv_grupo, nivel pai)       custo 2.257.556,81
 *   diferença                       149.568,05
 *
 * A diferença NÃO é erro de código. A loja 12 foi recarregada hoje
 * (`?prodmetricas=carga`) e `produto_metricas` passou a ter o custo correto
 * (0,74% → 48,67%), mas `casafruti_cmv_grupo` continuou com o valor ANTIGO
 * daquela loja até esta migration rodar. É exatamente o que o cron
 * `casafruti_cmv_realinhar` (02:50 UTC) faz toda noite — aqui é o disparo
 * imediato, para o número de hoje não esperar a madrugada.
 *
 * Idempotente: recalcula do zero a partir de `produto_metricas`.
 */
migrate(
  function (app) {
    const col = app.findCollectionByNameOrId('casafruti_cmv_grupo')
    const resumo = {}

    for (const per of ['202611', '202612']) {
      const acc = {}
      let pg = 0
      let lidos = 0

      while (pg < 60) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'id',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const x of lote) {
          const ce = x.getInt('codemp')
          const fat = Number(x.getFloat('fat')) || 0
          /* loja sem faturamento no mês não compõe — regra do card */
          if (!(fat > 0)) continue
          const gf = x.getInt('codgrupo')
          const gp = x.getInt('codgrupai')
          const custo = Number(x.getFloat('custo')) || 0
          const custoAA = Number(x.getFloat('custo_aa')) || 0
          const custoMA = Number(x.getFloat('custo_ma')) || 0
          const qm = Number(x.getFloat('qtd')) || 0
          const qaa = Number(x.getFloat('qtd_aa')) || 0
          const qma = Number(x.getFloat('qtd_ma')) || 0

          for (const alvo of [
            { niv: 'filho', cod: gf },
            { niv: 'pai', cod: gp },
          ]) {
            if (alvo.cod === null || alvo.cod === undefined || alvo.cod === 0) continue
            const k = alvo.niv + '_' + ce + '_' + alvo.cod
            if (!acc[k]) {
              acc[k] = {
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
            const z = acc[k]
            z.cm += custo
            z.caa += custoAA
            z.cma += custoMA
            z.qm += qm
            z.qaa += qaa
            z.qma += qma
          }
          lidos++
        }
        if (lote.length < 1000) break
        pg++
      }

      let gravados = 0
      let custoTotalPai = 0
      for (const k in acc) {
        const z = acc[k]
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
          const alvo = rec || new Record(col)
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
          gravados++
          if (z.niv === 'pai') custoTotalPai += z.cm
        } catch (_) {}
      }

      resumo[per] = {
        lidos: lidos,
        chaves: Object.keys(acc).length,
        gravados: gravados,
        custo_pai: Math.round(custoTotalPai * 100) / 100,
      }
      try {
        console.log(
          '[realinha] ' +
            per +
            ' lidos=' +
            lidos +
            ' chaves=' +
            Object.keys(acc).length +
            ' pai=' +
            Math.round(custoTotalPai * 100) / 100,
        )
      } catch (_) {}
    }

    throw new Error('REALINHA::' + JSON.stringify(resumo))
  },
  function (app) {},
)
