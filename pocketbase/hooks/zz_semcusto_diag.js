/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const periodo = String(q.periodo || '202612')
    const out = { emp: emp, periodo: periodo, etapas: [] }

    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo <= 0.01 && fat > 0',
        '+codprod',
        1000,
        0,
      )
      out.etapas.push('candidatos ok=' + (rs ? rs.length : 'null'))
    } catch (err) {
      out.etapas.push('candidatos ERRO: ' + String(err).slice(0, 200))
    }

    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo > 0.01',
        '+codprod',
        1000,
        0,
      )
      out.etapas.push('temMetrica ok=' + (rs ? rs.length : 'null'))
    } catch (err) {
      out.etapas.push('temMetrica ERRO: ' + String(err).slice(0, 200))
    }

    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        '(codprod = 21510 || codprod = 15307) && codemp = ' + Number(emp),
        '-data_ref',
        1000,
        0,
      )
      out.etapas.push('custo bloco ok=' + (rs ? rs.length : 'null'))
    } catch (err) {
      out.etapas.push('custo bloco ERRO: ' + String(err).slice(0, 200))
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
