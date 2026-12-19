/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const out = { emp: emp, amostra: [], conta: {} }

    const cand = []
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612' && codemp = " + emp + ' && custo <= 0.01 && fat > 0',
        '+codprod',
        1000,
        0,
      )
      for (const r of rs) cand.push(r.getInt('codprod'))
    } catch (err) {
      out.erro = String(err).slice(0, 150)
    }
    out.candidatos = cand.length

    /* PRODUTO A PRODUTO com CODEMP — a via confiavel */
    let semCusto = 0,
      comCusto = 0,
      semLinha = 0,
      erros = 0
    for (const c of cand) {
      try {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + c + ' && codemp = ' + emp,
          '-data_ref',
          1,
          0,
        )
        if (!rs || !rs.length) {
          semLinha++
          semCusto++
        } else {
          const v = rs[0].getFloat('cussemicm') || 0
          if (v > 0.01) comCusto++
          else semCusto++
          if (out.amostra.length < 6) {
            out.amostra.push({ codprod: c, valor: v, data: rs[0].getString('data_ref') })
          }
        }
      } catch (err) {
        erros++
      }
    }
    out.conta = { semCusto: semCusto, comCusto: comCusto, semLinha: semLinha, erros: erros }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
