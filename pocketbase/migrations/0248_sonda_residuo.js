/// <reference path="../pb_data/types.d.ts" />
/**
 * RESÍDUO N1 × N3 = R$ 658,30 (14/12/2026)
 * ========================================
 * MEDIDO em 14/12 18:00 UTC, dez/2026:
 *   N1 (12 grupos pai)  fat 4.322.162,50  custo 1.155.264,78  26,73%
 *   N3 (soma produtos)  fat 4.322.162,50  custo 1.154.606,48  26,71%
 *
 * O FATURAMENTO é idêntico. Só o CUSTO difere, em R$ 658,30.
 *
 * Hipótese: o N1 lê `casafruti_cmv_grupo` (recomputado pela migration 0241
 * somando `produto_metricas`), enquanto o N3 soma `produto_metricas` na hora.
 * Se os dois somam a mesma tabela, a diferença só pode vir de:
 *   (a) produto com `codgrupai` nulo — entra no N3 e não entra no N1;
 *   (b) loja sem faturamento no mês que o N1 exclui e o N3 não;
 *   (c) linha duplicada em cmv_grupo.
 *
 * Esta sonda mede as três coisas de uma vez.
 */
migrate(
  function (app) {
    const PER = '202612'
    let comCusto = 0
    let custoTotal = 0
    let fatTotal = 0
    let semPaiCusto = 0
    let semPaiFat = 0
    let semPaiProdutos = 0
    let lojaSemFatCusto = 0
    const porEmp = {}

    let pg = 0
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
        const cus = Number(x.getFloat('custo')) || 0
        const pai = x.getInt('codgrupai')
        if (!porEmp[ce]) porEmp[ce] = { fat: 0, custo: 0, semPai: 0 }
        if (!(fat > 0)) {
          lojaSemFatCusto += cus
          continue
        }
        comCusto++
        custoTotal += cus
        fatTotal += fat
        porEmp[ce].fat += fat
        porEmp[ce].custo += cus
        if (pai === null || pai === undefined || pai === 0) {
          semPaiCusto += cus
          semPaiFat += fat
          semPaiProdutos++
          porEmp[ce].semPai++
        }
      }
      if (lote.length < 1000) break
      pg++
    }

    /* soma do que está gravado em cmv_grupo nível pai */
    let cmvPai = 0
    let cmvPaiN = 0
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
      for (const y of lote2) {
        cmvPai += Number(y.getFloat('custo_mes')) || 0
        cmvPaiN++
      }
      if (lote2.length < 1000) break
      pg2++
    }

    const out = {
      n3: {
        produtos: comCusto,
        fat: Math.round(fatTotal * 100) / 100,
        custo: Math.round(custoTotal * 100) / 100,
      },
      n1_gravado: { registros: cmvPaiN, custo: Math.round(cmvPai * 100) / 100 },
      diferenca: Math.round((cmvPai - custoTotal) * 100) / 100,
      diagnostico: {
        produtos_sem_grupo_pai: semPaiProdutos,
        custo_desses_produtos: Math.round(semPaiCusto * 100) / 100,
        fat_desses_produtos: Math.round(semPaiFat * 100) / 100,
        custo_de_loja_sem_faturamento: Math.round(lojaSemFatCusto * 100) / 100,
      },
      por_empresa: porEmp,
    }
    throw new Error('RESIDUO::' + JSON.stringify(out))
  },
  function (app) {},
)
