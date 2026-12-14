/// <reference path="../pb_data/types.d.ts" />
/** PROVA — restaram datas impossíveis? Temporária. */
migrate(
  function (app) {
    const HOJE = '2026-12-14'
    const PISO = '2000-01-01'
    const out = []

    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]) {
      let restou = 0
      try {
        let pg = 0
        while (pg < 20) {
          const lote = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp + " && (data_ref > '" + HOJE + "' || data_ref < '" + PISO + "')",
            'id',
            200,
            pg * 200,
          )
          if (!lote || !lote.length) break
          restou += lote.length
          if (lote.length < 200) break
          pg++
        }
      } catch (_) {}

      /* e a data MAIS RECENTE agora, que é o que o CMV usa */
      let maxOk = ''
      try {
        const l = app.findRecordsByFilter(
          'casafruti_custo',
          'codemp = ' + emp + " && data_ref <= '" + HOJE + "'",
          '-data_ref',
          1,
          0,
        )
        if (l && l.length) maxOk = String(l[0].getString('data_ref') || '')
      } catch (_) {}

      out.push({ emp: emp, datas_invalidas_restantes: restou, max_valida: maxOk })
    }

    throw new Error('DATAS_OK::' + JSON.stringify(out))
  },
  function (app) {},
)
