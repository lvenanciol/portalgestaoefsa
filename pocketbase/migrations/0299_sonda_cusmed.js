/// <reference path="../pb_data/types.d.ts" />
/** SONDA 21 — `cusmed` em casafruti_custo: é lido por alguém? Só leitura. */
migrate(
  function (app) {
    const out = {}

    /* 1) amostra: cusmed vs cussemicm */
    try {
      const l = app.findRecordsByFilter('casafruti_custo', 'cussemicm > 0', '-data_ref', 5, 0)
      out.amostra = l.map(function (r) {
        return {
          p: r.getInt('codprod'),
          e: r.getInt('codemp'),
          d: r.getString('data_ref'),
          sem: Math.round((r.getFloat('cussemicm') || 0) * 10000) / 10000,
          med: Math.round((r.getFloat('cusmed') || 0) * 10000) / 10000,
        }
      })
    } catch (e) {
      out.amostra = 'erro'
    }

    /* 2) quantos registros têm cusmed > 0 */
    let comMed = 0
    let total = 0
    try {
      let pg = 0
      while (pg < 30) {
        const lote = app.findRecordsByFilter('casafruti_custo', 'cusmed > 0', 'id', 500, pg * 500)
        if (!lote || !lote.length) break
        comMed += lote.length
        if (lote.length < 500) break
        pg++
      }
      out.com_cusmed_positivo_min = comMed
      out.total_tabela = app.countRecords('casafruti_custo')
    } catch (_) {
      out.com_cusmed = 'erro'
    }

    /* 3) a rota de carga grava em quais campos? listar os campos da coleção */
    try {
      const col = app.findCollectionByNameOrId('casafruti_custo')
      out.campos = col.fields.map(function (f) {
        return f.name
      })
    } catch (_) {
      out.campos = 'erro'
    }

    throw new Error('S21::' + JSON.stringify(out))
  },
  function (app) {},
)
