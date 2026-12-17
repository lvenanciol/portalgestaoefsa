/// <reference path="../pb_data/types.d.ts" />
/**
 * BACKFILL DO AGREGADO — direto na migration.
 *
 * POR QUE ASSIM: a mesma varredura feita via HTTP estourou em 120 s (o
 * gateway corta a requisição). Dentro do `apply` o limite é maior e a
 * varredura já se provou viável — foi assim que medi a completude das 10
 * lojas em 17/12.
 *
 * Grava em `casafruti_estoque_agregado` o total por (periodo, codemp) da
 * competencia 202612, a partir de `casafruti_estoque_periodo`, que a carga
 * ja preencheu com qtd x custo.
 *
 * Termina SEM throw: migration que grava e termina com erro sofre ROLLBACK.
 */
migrate(
  function (app) {
    const per = '202612'
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    let colAg = null
    try {
      colAg = app.findCollectionByNameOrId('casafruti_estoque_agregado')
    } catch (_) {
      return
    }
    if (!colAg) return

    for (const emp of EMPRESAS) {
      let soma = 0
      let itens = 0
      let semC = 0
      let dataRef = ''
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
          itens++
          const qd = Number(r.getFloat('qtd')) || 0
          const cs = Number(r.getFloat('custo')) || 0
          if (qd !== 0 && cs <= 0.01) semC++
          if (!dataRef) dataRef = String(r.getString('data_ref') || '')
        }
        if (lote.length < 1000) break
        pg++
      }
      if (itens === 0) continue

      try {
        let rec = null
        try {
          rec = app.findFirstRecordByFilter(
            'casafruti_estoque_agregado',
            "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
          )
        } catch (_) {}
        const alvo = rec || new Record(colAg)
        alvo.set('periodo', per)
        alvo.set('codemp', emp)
        alvo.set('tipo_estoque', 'inventario')
        alvo.set('valor', r2(soma))
        alvo.set('itens', itens)
        alvo.set('linhas_sem_custo', semC)
        alvo.set('data_ref', dataRef)
        alvo.set('faixas', 'backfill-migration')
        alvo.set('por_faixa', JSON.stringify({ bf: { v: r2(soma), i: itens, s: semC } }))
        app.save(alvo)
      } catch (_) {}
    }
  },
  function (app) {},
)
