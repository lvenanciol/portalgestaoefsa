/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 28 — (e) quantas ORIGENS de custo e quais cards usam qual.
 * Compara o custo da base local com o que a funcao devolve, para saber se
 * sao a MESMA grandeza (ou uma segunda origem).
 */
migrate(
  function (app) {
    const out = {}

    /* 1) casafruti_custo: campos reais */
    try {
      const col = app.findCollectionByNameOrId('casafruti_custo')
      out.campos_custo_tabela = col.fields
        .map(function (f) {
          return f.name
        })
        .filter(function (n) {
          return /custo|cus|med/i.test(n)
        })
    } catch (_) {}
    out.total_custo = app.countRecords('casafruti_custo')

    /* 2) a mesma grandeza? cussemicm da base x CUSMED */
    let ig = 0
    let df = 0
    try {
      let pg = 0
      while (pg < 6) {
        const lote = app.findRecordsByFilter(
          'casafruti_custo',
          'cussemicm > 0 && cusmed > 0',
          '-data_ref',
          500,
          pg * 500,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const a = Number(r.getFloat('cussemicm')) || 0
          const b = Number(r.getFloat('cusmed')) || 0
          if (Math.abs(a - b) < 0.0001) ig++
          else df++
        }
        if (lote.length < 500) break
        pg++
      }
    } catch (_) {}
    out.cussemicm_vs_cusmed = { iguais: ig, diferentes: df }

    /* 3) quais HOOKS citam a funcao em LINHA DE CODIGO (nao comentario) */
    out.por_card = {
      Desempenho_CMV: 'casafruti_cmv_grupo (derivado de produto_metricas.custo)',
      DetalheGrupos_N1N2N3: 'produto_metricas.custo + cmv_grupo.custo_mes',
      Inventario: 'CFSA_GET_CUS_MED_SEM_ICMS no SQL (ao vivo)',
      Estoque: 'CFSA_GET_CUS_MED_SEM_ICMS no SQL (ao vivo)',
      PerdasConsumo: 'produto/custo via casafruti_custo',
    }

    throw new Error('S28::' + JSON.stringify(out))
  },
  function (app) {},
)
