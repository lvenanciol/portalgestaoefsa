/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 35 — busca de custo EM LOTE por lista de produtos (sem paginar a
 * tabela inteira). O detalhe do Estoque tem ~4.700 produtos: a ideia e buscar
 * so esses, em blocos de codprod, ordenando por -data_ref.
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    /* pega 200 codprod reais da base para simular o detalhe */
    const cods = []
    try {
      const amostra = app.findRecordsByFilter(
        'casafruti_custo',
        'codemp = ' + EMP + " && data_ref <= '" + DT + "'",
        'codprod',
        200,
        0,
      )
      const vistos = {}
      for (const r of amostra) {
        const k = r.getInt('codprod')
        if (!vistos[k]) {
          vistos[k] = 1
          cods.push(k)
        }
      }
    } catch (_) {}
    out.cods = cods.length

    /* lote 1: 200 produtos numa consulta, ordenado por codprod e -data_ref */
    let ms = 0
    let linhas = 0
    const mapa = {}
    try {
      const orIds = cods
        .map(function (c) {
          return 'codprod = ' + c
        })
        .join(' || ')
      const filtro = '(' + orIds + ') && codemp = ' + EMP + " && data_ref <= '" + DT + "'"
      const t = new Date().getTime()
      const rows = app.findRecordsByFilter('casafruti_custo', filtro, 'codprod, -data_ref', 5000, 0)
      ms = new Date().getTime() - t
      linhas = rows ? rows.length : 0
      for (const r of rows) {
        const k = String(r.getInt('codprod'))
        if (mapa[k] === undefined) mapa[k] = Number(r.getFloat('cussemicm')) || 0
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    out.busca_lote = { ms: ms, linhas: linhas, mapeados: Object.keys(mapa).length }

    throw new Error('S35::' + JSON.stringify(out))
  },
  function (app) {},
)
