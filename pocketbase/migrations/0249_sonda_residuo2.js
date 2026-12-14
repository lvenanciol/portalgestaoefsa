/// <reference path="../pb_data/types.d.ts" />
/**
 * RESÍDUO N1 × N3, MEDIDO COM O DADO RECÉM-ALINHADO — 14/12/2026
 * ==============================================================
 * Depois do realinhamento (migration 0248), dez/2026 ficou:
 *   custo dos grupos PAI gravados = 2.256.898,86
 *   soma de `custo` em produto_metricas (N3) = 2.107.988,76
 *
 * A diferença de ~R$ 149 mil NÃO é o resíduo de R$ 658 do relatório antigo —
 * é outra coisa, e maior. Duas causas possíveis:
 *   (A) o realinhamento conta o MESMO produto em dois grupos pai (produto
 *       aparecendo em mais de uma linha por loja);
 *   (B) `codgrupai` repetido entre subgrupos distintos, somando duas vezes.
 *
 * Esta sonda compara, por empresa: soma do custo por PRODUTO (uma vez cada) e
 * soma do custo por GRUPO PAI (que pode contar o produto mais de uma vez se
 * houver duplicata de chave).
 */
migrate(
  function (app) {
    const PER = '202612'
    const porEmpProduto = {}
    const porEmpPai = {}
    const chaves = {}

    let pg = 0
    let totalCusto = 0
    while (pg < 40) {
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
        const ce = String(x.getInt('codemp'))
        const fat = Number(x.getFloat('fat')) || 0
        if (!(fat > 0)) continue
        const cus = Number(x.getFloat('custo')) || 0
        const cp = String(x.getInt('codprod'))
        const gp = String(x.getInt('codgrupai'))
        totalCusto += cus
        porEmpProduto[ce] = (porEmpProduto[ce] || 0) + cus
        porEmpPai[ce] = (porEmpPai[ce] || 0) + cus
        /* chave (loja, produto) — se repetir, há duplicata na tabela */
        const k = ce + '|' + cp
        chaves[k] = (chaves[k] || 0) + 1
      }
      if (lote.length < 1000) break
      pg++
    }

    let duplicadas = 0
    let custoDuplicado = 0
    for (const k in chaves) {
      if (chaves[k] > 1) {
        duplicadas++
        custoDuplicado += chaves[k] - 1
      }
    }

    /* soma gravada em cmv_grupo nivel pai */
    let cmvPai = 0
    let pg2 = 0
    while (pg2 < 20) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'id',
          1000,
          pg2 * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote2 || !lote2.length) break
      for (const y of lote2) cmvPai += Number(y.getFloat('custo_mes')) || 0
      if (lote2.length < 1000) break
      pg2++
    }

    throw new Error(
      'RESIDUO2::' +
        JSON.stringify({
          n3_soma_produtos: Math.round(totalCusto * 100) / 100,
          n1_gravado_pai: Math.round(cmvPai * 100) / 100,
          diferenca: Math.round((cmvPai - totalCusto) * 100) / 100,
          chaves_produto_loja: Object.keys(chaves).length,
          chaves_duplicadas: duplicadas,
          linhas_extras: custoDuplicado,
          por_empresa_produto: porEmpProduto,
        }),
    )
  },
  function (app) {},
)
