/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL DE PARIDADE DAS 10 LOJAS
 * ====================================
 * Compara, loja a loja:
 *   · o AGREGADO (o que a carga grava)
 *   · o detalhe somado linha a linha (a verdade da tela)
 *
 * Se os dois fecham, o resumo do nivel 1 mostra o MESMO numero do rodape do
 * detalhe. Termina sem throw.
 */
migrate(
  function (app) {
    const per = '202612'
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const out = { per: per, lojas: {}, total_ag: 0, total_det: 0, max_dif: 0 }

    for (const emp of EMPRESAS) {
      let agV = null
      let agI = 0
      try {
        const ag = app.findFirstRecordByFilter(
          'casafruti_estoque_agregado',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
        )
        agV = r2(ag.getFloat('valor'))
        agI = ag.getInt('itens') || 0
      } catch (_) {}

      let soma = 0
      let it = 0
      let pg = 0
      while (pg < 12) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
            'codprod',
            1000,
            pg * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          soma += Number(r.getFloat('valor')) || 0
          it++
        }
        if (lote.length < 1000) break
        pg++
      }
      const detV = r2(soma)
      const dif = agV === null ? null : r2(agV - detV)
      if (dif !== null && Math.abs(dif) > out.max_dif) out.max_dif = Math.abs(dif)
      out.total_ag = r2(out.total_ag + (agV || 0))
      out.total_det = r2(out.total_det + detV)
      out.lojas[emp] = { ag: agV, ag_i: agI, det: detV, det_i: it, dif: dif }
    }

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: 'paridade_10' })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'paridade_10')
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      app.save(rec)
    } catch (_) {}
    console.log('[PAR-10] max_dif=' + out.max_dif + ' total=' + out.total_ag)
  },
  function (app) {},
)
