/// <reference path="../pb_data/types.d.ts" />
/**
 * A TABELA LOCAL ESTA COMPLETA?
 * =============================
 * A carga grava 1 linha por produto em `casafruti_estoque_periodo` com
 * qtd, custo e valor JA CALCULADOS. Se ela estiver completa, o resumo pode
 * ser somado LOCALMENTE — sem chamar a funcao do ERP.
 *
 * Compara: linhas e soma de valor por loja em `estoque_periodo`
 * contra o que esta gravado em `estoque_resumo` (que veio do ERP).
 */
migrate(
  function (app) {
    const per = '202612'
    const out = { per: per, local: {}, resumo: {}, cache: {} }

    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      /* soma local em lotes, para nao estourar memoria */
      let soma = 0
      let qtdLinhas = 0
      let semC = 0
      let pg = 0
      while (pg < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
            'codprod',
            1000,
            pg * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          soma += Number(r.getFloat('valor')) || 0
          qtdLinhas++
          const q = Number(r.getFloat('qtd')) || 0
          const c = Number(r.getFloat('custo')) || 0
          if (q !== 0 && c <= 0.01) semC++
        }
        if (lote.length < 1000) break
        pg++
      }
      out.local[emp] = { linhas: qtdLinhas, valor: Math.round(soma * 100) / 100, sem: semC }

      try {
        const rr = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.resumo[emp] = {
          v: Math.round((Number(rr.getFloat('valor')) || 0) * 100) / 100,
          i: rr.getInt('itens') || 0,
        }
      } catch (_) {
        out.resumo[emp] = null
      }
    }

    throw new Error('C::' + JSON.stringify(out))
  },
  function (app) {},
)
