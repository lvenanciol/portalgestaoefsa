/// <reference path="../pb_data/types.d.ts" />
/**
 * TAREFA CMV (e) — casafruti_custo esta atualizada? SO LEITURA.
 * Mede: ultima data de referencia por empresa, total de linhas e se ha
 * empresas sem custo recente.
 */
migrate(
  function (app) {
    const out = { por_empresa: [], total: 0 }
    let tot = 0
    try {
      /* amostra por empresa: a data mais recente */
      for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
        let ult = ''
        let n = 0
        try {
          const rs = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp,
            '-data_ref',
            1,
            0,
          )
          if (rs && rs.length) ult = rs[0].getString('data_ref')
        } catch (_) {}
        out.por_empresa.push({ emp: emp, ultima: ult })
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    /* total de linhas (contagem por pagina) */
    try {
      let pg = 0
      while (pg < 40) {
        const lote = app.findRecordsByFilter('casafruti_custo', '', 'id', 1000, pg * 1000)
        if (!lote || !lote.length) break
        tot += lote.length
        if (lote.length < 1000) break
        pg++
      }
    } catch (_) {}
    out.total = tot
    throw new Error('CT::' + JSON.stringify(out))
  },
  function (app) {},
)
