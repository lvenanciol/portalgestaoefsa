/// <reference path="../pb_data/types.d.ts" />
/**
 * BACKFILL DO AGREGADO — competencia 202610. 17/12/2026.
 *
 * Autorizado pelo dono (itens 1 e 2). A tabela `casafruti_estoque_periodo`
 * ja tem o detalhe por produto com qtd x custo; aqui so somo em
 * `casafruti_estoque_agregado`, para o resumo do nivel 1 nao precisar varrer
 * ~50 mil linhas na leitura (foi o que dava HTTP 504).
 *
 * Uma competencia por migration: a varredura das 10 lojas cabe no apply, e
 * assim cada etapa tem resultado proprio e verificavel.
 *
 * Termina SEM throw: migration que grava e termina com erro sofre ROLLBACK.
 */
migrate(
  function (app) {
    const per = '202610'
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    let colAg = null
    try {
      colAg = app.findCollectionByNameOrId('casafruti_estoque_agregado')
    } catch (_) {
      return
    }
    if (!colAg) return

    let gravados = 0
    let total = 0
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
            "periodo = '" + per + "' && codemp = " + emp,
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
        alvo.set('faixas', 'backfill')
        alvo.set('por_faixa', JSON.stringify({ bf: { v: r2(soma), i: itens, s: semC } }))
        app.save(alvo)
        gravados++
        total += r2(soma)
      } catch (_) {}
    }
    console.log('[BF-' + per + '] gravados=' + gravados + ' total=' + r2(total))
  },
  function (app) {},
)
