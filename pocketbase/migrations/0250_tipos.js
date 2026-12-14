/// <reference path="../pb_data/types.d.ts" />
/**
 * POR QUE A LIMPEZA NÃO PEGOU — 14/12/2026
 * ========================================
 * A migration 0249 (limpa2) reportou sucesso, mas o resíduo da loja 6 segue
 * em R$ 636,09. Os 13 registros continuam lá.
 *
 * Suspeita: `getInt('codgrupo')` devolve 0 nos registros de `cmv_grupo`
 * (campo gravado como texto ou nulo), então a chave montada na limpeza
 * (`filho|6|0`) nunca casa com o que eu esperava — e, pior, a chave pode
 * estar colidindo entre registros diferentes.
 *
 * Esta sonda lê os 13 registros e mostra o TIPO e o VALOR CRU de codgrupo,
 * codemp e nivel, sem conversão.
 */
migrate(
  function (app) {
    const PER = '202612'
    const LOJA = 6
    const vistos = []

    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && codemp = " + LOJA,
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const y of lote) {
        const custo = Number(y.getFloat('custo_mes')) || 0
        if (custo <= 0.005) continue
        vistos.push({
          id: String(y.id).slice(-6),
          codgrupo_raw: String(y.get('codgrupo')),
          codgrupo_int: y.getInt('codgrupo'),
          codemp_raw: String(y.get('codemp')),
          nivel_raw: String(y.get('nivel')),
          custo: Math.round(custo * 100) / 100,
        })
      }
      if (lote.length < 500) break
      pg++
    }

    throw new Error('TIPOS::' + JSON.stringify({ n: vistos.length, registros: vistos }))
  },
  function (app) {},
)
