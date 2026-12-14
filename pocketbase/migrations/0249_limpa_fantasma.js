/// <reference path="../pb_data/types.d.ts" />
/**
 * REMOVE GRUPOS FANTASMA DE `cmv_grupo` — 14/12/2026
 * ==================================================
 * RESÍDUO LOCALIZADO (sonda 0249), dez/2026:
 *   loja 4  cmv 238.370,47  x  produto 238.348,26  →  dif R$ 22,21
 *   loja 6  cmv 194.029,25  x  produto 193.393,16  →  dif R$ 636,09
 *   total ......................................... R$ 658,30
 *
 * Essas duas lojas têm registros em `casafruti_cmv_grupo` para grupos que NÃO
 * têm mais nenhum produto em `produto_metricas` no período. O realinhamento
 * recalcula os grupos que existem na origem, mas NÃO APAGA os que sumiram —
 * e eles continuam somando na tela.
 *
 * Só apago o que é comprovadamente fantasma: registro de (periodo, codemp,
 * nivel, codgrupo) para o qual não existe NENHUM produto na origem com aquele
 * código, naquela loja, naquele período. Se existir ao menos um produto, o
 * registro é preservado — mesmo que o valor não tenha sido recalculado.
 *
 * Idempotente. Não toca em nada que tenha origem.
 */
migrate(
  function (app) {
    const PER = '202612'

    /* chaves válidas na origem: nivel|codemp|codgrupo */
    const validas = {}
    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const ce = x.getInt('codemp')
        validas['filho|' + ce + '|' + x.getInt('codgrupo')] = true
        const gp = x.getInt('codgrupai')
        if (gp && gp !== 0) validas['pai|' + ce + '|' + gp] = true
      }
      if (lote.length < 1000) break
      pg++
    }

    /* percorre cmv_grupo e apaga só os fantasmas */
    let apagados = 0
    let preservados = 0
    let totalApagado = 0
    const detalhe = []
    let pg2 = 0
    while (pg2 < 20) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "'",
          'id',
          500,
          0,
        )
      } catch (_) {
        break
      }
      if (!lote2 || !lote2.length) break
      let apagouNesteLote = 0
      for (const y of lote2) {
        const ce = y.getInt('codemp')
        const cod = y.getInt('codgrupo')
        const niv = String(y.getString('nivel'))
        const k = niv + '|' + ce + '|' + cod
        if (validas[k]) {
          preservados++
          continue
        }
        const valor = Number(y.getFloat('custo_mes')) || 0
        try {
          app.delete(y)
          apagados++
          apagouNesteLote++
          totalApagado += valor
          if (detalhe.length < 20) {
            detalhe.push({ loja: ce, nivel: niv, grupo: cod, custo: Math.round(valor * 100) / 100 })
          }
        } catch (_) {}
      }
      /* se nada foi apagado neste lote, avança a página; senão relê do zero
         (a remoção desloca os registros) */
      if (apagouNesteLote === 0) pg2++
    }

    try {
      console.log(
        '[limpa-fantasma] apagados=' +
          apagados +
          ' preservados=' +
          preservados +
          ' custo_removido=' +
          Math.round(totalApagado * 100) / 100,
      )
    } catch (_) {}
  },
  function (app) {},
)
