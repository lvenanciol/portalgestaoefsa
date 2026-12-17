/// <reference path="../pb_data/types.d.ts" />
/** Le o estado gravado do sem-custo-resumo por competencia. SO LEITURA. */
migrate(
  function (app) {
    const out = []
    for (const per of ['202511', '202512', '202610', '202611', '202612']) {
      let fr = null
      let hf = null
      let tot = 0
      try {
        const rs = app.findRecordsByFilter(
          'casafruti_sem_custo_resumo',
          "periodo = '" + per + "'",
          'nivel',
          500,
          0,
        )
        tot = (rs || []).length
        for (const r of rs || []) {
          if (r.getString('nivel') === 'filho' && r.getInt('codgrupo') === 10100)
            fr = r.getFloat('qtd_sem_custo')
          if (r.getString('nivel') === 'pai' && r.getInt('codgrupo') === 10000)
            hf = r.getFloat('qtd_sem_custo')
        }
      } catch (_) {}
      out.push({ p: per, linhas: tot, frutas: fr, hortifruti: hf })
    }
    throw new Error('LE::' + JSON.stringify(out))
  },
  function (app) {},
)
