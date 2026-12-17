/// <reference path="../pb_data/types.d.ts" />
/**
 * DIAG — por que `mapeados=0` no mapa de custo do Estoque?
 * A variavel usada no lote pode nao ser `rIt` naquele ponto do codigo.
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    /* 1) findRecordsByFilter com filtro de 2 produtos funciona? */
    try {
      const rows = app.findRecordsByFilter(
        'casafruti_custo',
        '(codprod = 1 || codprod = 2) && codemp = ' + EMP + " && data_ref <= '" + DT + "'",
        'codprod, -data_ref',
        100,
        0,
      )
      out.teste_2prod = rows ? rows.length : 0
    } catch (e) {
      out.teste_2prod = 'ERRO ' + String(e).slice(0, 90)
    }

    /* 2) o filtro com data entre aspas simples funciona? */
    try {
      const rows2 = app.findRecordsByFilter(
        'casafruti_custo',
        'codprod = 1 && codemp = ' + EMP,
        '-data_ref',
        5,
        0,
      )
      out.teste_sem_data = rows2 ? rows2.length : 0
      if (rows2 && rows2.length) {
        out.amostra_data = rows2[0].getString('data_ref')
        out.amostra_custo = rows2[0].getFloat('cussemicm')
      }
    } catch (e) {
      out.teste_sem_data = 'ERRO ' + String(e).slice(0, 90)
    }

    /* 3) existe produto 1 na emp 1? */
    try {
      const r3 = app.findRecordsByFilter('casafruti_custo', 'codprod = 1 && codemp = 1', '', 3, 0)
      out.prod1_emp1 = r3 ? r3.length : 0
    } catch (_) {}

    throw new Error('D::' + JSON.stringify(out))
  },
  function (app) {},
)
