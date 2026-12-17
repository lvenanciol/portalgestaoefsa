/// <reference path="../pb_data/types.d.ts" />
/** Le o resumo sem-custo de FRUTAS. Só leitura. */
migrate(
  function (app) {
    const out = []
    for (const cod of [10100, 10000, 20200]) {
      for (const niv of ['filho', 'pai']) {
        try {
          const r = app.findFirstRecordByFilter(
            'casafruti_sem_custo_resumo',
            "periodo = '202611' && nivel = '" + niv + "' && codgrupo = " + cod,
          )
          out.push({
            cod: cod,
            n: niv,
            q: r.getFloat('qtd_sem_custo'),
            fat: Math.round((r.getFloat('fat_sem_custo') || 0) * 100) / 100,
          })
        } catch (_) {}
      }
    }
    throw new Error('R::' + JSON.stringify(out))
  },
  function (app) {},
)
