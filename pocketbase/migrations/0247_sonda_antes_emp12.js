/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — RELÊ O CUSTO GRAVADO DE UMA LOJA ANTES DA RECARGA (14/12/2026)
 * ======================================================================
 * Régua de antes. Depois da recarga com a correção, a mesma consulta tem de
 * mostrar custo > 0 nos produtos que hoje estão sem.
 *
 * Loja 12 (Conde de Bonfim, a maior das afetadas): fat R$ 863.229,30 com
 * custo R$ 6.396,69 = 0,77%. Esperado depois: perto de 45-50%, como as
 * lojas 1, 3, 4 e 6.
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMP = 12
    let pg = 0
    let produtos = 0
    let comCusto = 0
    let fat = 0
    let custo = 0
    let qtd = 0

    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612' && codemp = " + EMP,
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        produtos++
        const c = Number(x.getFloat('custo')) || 0
        if (c > 0.01) comCusto++
        fat += Number(x.getFloat('fat')) || 0
        custo += c
        qtd += Number(x.getFloat('qtd')) || 0
      }
      if (lote.length < 1000) break
      pg++
    }

    throw new Error(
      'ANTES_EMP12::' +
        JSON.stringify({
          emp: EMP,
          produtos: produtos,
          com_custo: comCusto,
          sem_custo: produtos - comCusto,
          fat: Math.round(fat * 100) / 100,
          custo: Math.round(custo * 100) / 100,
          pct: fat ? Math.round((custo / fat) * 10000) / 100 : null,
        }),
    )
  },
  function (app) {},
)
