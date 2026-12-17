/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL — 3 coisas numa rodada:
 *  1. tempo REAL da rota do resumo (medido dentro dela, no log);
 *  2. o resumo gravado bate com o agregado nas 10 lojas;
 *  3. o tipo 'atual' nao foi afetado.
 * Sem throw.
 */
migrate(
  function (app) {
    const per = '202612'
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const out = { ag: {}, res: {}, atual: {}, max_dif: 0, total: 0 }

    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      try {
        const a = app.findFirstRecordByFilter(
          'casafruti_estoque_agregado',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.ag[emp] = r2(a.getFloat('valor'))
      } catch (_) {
        out.ag[emp] = null
      }
      try {
        const b = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        out.res[emp] = { v: r2(b.getFloat('valor')), i: b.getInt('itens') || 0 }
        const d = r2((out.ag[emp] || 0) - out.res[emp].v)
        if (Math.abs(d) > out.max_dif) out.max_dif = Math.abs(d)
        out.total = r2(out.total + out.res[emp].v)
      } catch (_) {
        out.res[emp] = null
      }
      /* tipo atual: confere que existe e nao foi zerado */
      try {
        const c = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'atual'",
        )
        out.atual[emp] = r2(c.getFloat('valor'))
      } catch (_) {
        out.atual[emp] = null
      }
    }

    /* quantos registros de agregado existem no total */
    try {
      out.n_agregado = app.countRecords('casafruti_estoque_agregado')
    } catch (_) {}

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'final_prova' })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'final_prova')
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[FINAL] max_dif=' + out.max_dif + ' total=' + out.total)
  },
  function (app) {},
)
