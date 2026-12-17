/// <reference path="../pb_data/types.d.ts" />
/**
 * ITEM 5 — "Dados atualizados em 15/12/2026 22:40" esta correto?
 *
 * A data vem do `updated` mais recente de `casafruti_produto_metricas` do
 * periodo. Meço o `updated` MAXIMO real por periodo para comparar com o que a
 * tela mostra.
 */
migrate(
  function (app) {
    const out = {}
    for (const per of ['202611', '202612', '202610']) {
      let maxUpd = ''
      let minUpd = ''
      let n = 0
      let pg = 0
      while (pg < 6) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "'",
            '-updated',
            500,
            pg * 500,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          n++
          const u = String(r.getString('updated') || '')
          if (!maxUpd || u > maxUpd) maxUpd = u
          if (!minUpd || u < minUpd) minUpd = u
        }
        if (lote.length < 500) break
        pg++
      }
      out[per] = { n_amostra: n, updated_max: maxUpd, updated_min: minUpd }
    }
    /* e a data que o card usa: a rota nuvem manda atualizado_em */
    throw new Error('U::' + JSON.stringify(out))
  },
  function (app) {},
)
