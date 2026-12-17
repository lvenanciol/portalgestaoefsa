/// <reference path="../pb_data/types.d.ts" />
/**
 * MEDICOES DA RODADA 17/12 (tarde) — CFAT c4 e GRADE9.
 *
 * c4) "desmarcado mostra 5 itens com custo 0 e R$ Mes > 0; marcado mostra 8.
 *      Qual e o correto? Quantos itens tem venda e custo zerado?"
 *     Conto, em FRUTAS / nov-2026, quantos produtos tem faturamento > 0 e:
 *       · custo EXATAMENTE 0
 *       · custo <= 0,01 (o criterio de "sem custo" documentado)
 *       · custo nulo/ausente
 *
 * GRADE9) "dez/26 na grade de lojas: coluna R$ A.A zerada".
 *     Confiro se existe dado de A.A (ano anterior) para 202612 e 202512.
 */
migrate(
  function (app) {
    const out = { frutas: {}, aa_dez: {}, aa_nov: {} }

    /* --- acha o grupo FRUTAS --- */
    let codFrutas = null
    try {
      const g = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202611' && descrgrupo ~ 'FRUTA'",
        '',
        10,
        0,
      )
      if (g && g.length) codFrutas = g[0].getInt('codgrupo')
      out.frutas.amostra_grupo = (g || []).slice(0, 3).map(function (r) {
        return {
          cod: r.getInt('codgrupo'),
          nome: String(r.getString('descrgrupo')),
          emp: r.getInt('codemp'),
        }
      })
    } catch (e) {
      out.frutas.erro_grupo = String(e).slice(0, 60)
    }
    out.frutas.cod = codFrutas

    /* --- conta produtos de FRUTAS em nov/26 --- */
    if (codFrutas !== null) {
      let total = 0
      let fatPos = 0
      let custoZero = 0
      let custoSem = 0
      let custoNulo = 0
      const amostraZero = []
      const amostraNulo = []
      let pg = 0
      while (pg < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202611' && codgrupo = " + codFrutas,
            'codprod',
            500,
            pg * 500,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const p of lote) {
          total++
          const fat = Number(p.getFloat('faturamento')) || Number(p.getFloat('fat_mes')) || 0
          const cus = Number(p.getFloat('custo')) || 0
          if (fat > 0) {
            fatPos++
            if (cus === 0) {
              custoZero++
              if (amostraZero.length < 12) {
                amostraZero.push({ cod: p.getInt('codprod'), fat: fat, cus: cus })
              }
            } else if (cus <= 0.01) {
              custoSem++
            }
          }
        }
        if (lote.length < 500) break
        pg++
      }
      out.frutas = {
        cod: codFrutas,
        total: total,
        fat_positivo: fatPos,
        custo_exatamente_zero: custoZero,
        custo_0_a_001: custoSem,
        soma_dos_dois: custoZero + custoSem,
        amostra: amostraZero,
      }
    }

    /* --- A.A: existe dado de ano anterior para dez/26 e nov/26? --- */
    for (const per of ['202612', '202512']) {
      let n = 0
      let somaFatAA = 0
      let somaLojas = 0
      try {
        const lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "'",
          'codemp',
          500,
          0,
        )
        const lojas = {}
        for (const r of lote || []) {
          n++
          somaFatAA += Number(r.getFloat('fat_aa')) || 0
          lojas[String(r.getInt('codemp'))] = 1
        }
        somaLojas = Object.keys(lojas).length
      } catch (_) {}
      const alvo = per === '202612' ? out.aa_dez : out.aa_nov
      alvo.n = n
      alvo.fat_aa_soma = Math.round(somaFatAA * 100) / 100
      alvo.lojas = somaLojas
    }

    throw new Error('M::' + JSON.stringify(out))
  },
  function (app) {},
)
