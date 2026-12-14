/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 4 — POR QUE CINCO LOJAS TÊM CUSTO ~ZERO? (14/12/2026)
 * ===========================================================
 * MEDIDO (sonda 0245, dez/2026 por loja): emp8 0,32% · emp9 0,92% · emp10
 * 0,38% · emp12 0,77% · emp13 0,41% — contra 46-52% nas lojas 1, 3, 4, 6.
 *
 * Hipótese: `casafruti_custo` guarda uma linha por (produto, empresa, data em
 * que o custo mudou). Se a loja tem POUCAS datas, o custo por unidade sai
 * ~0 porque a tela busca o custo NA DATA da venda e não acha.
 *
 * Esta sonda mede, por empresa:
 *   · quantos registros de custo existem até hoje
 *   · quantos PRODUTOS distintos têm custo
 *   · quantas DATAS distintas existem (a densidade da série)
 *   · o custo de dez/2026: linhas de produto_metricas SEM custo encontrado
 *
 * Tudo com filtro por empresa (usa índice), uma consulta por vez.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let nCusto = 0
      const prods = {}
      const datas = {}
      let pg = 0

      /* amostra: 20 páginas de 500 = 10 mil linhas por empresa, suficiente
         para comparar densidade entre lojas sem estourar o tempo */
      while (pg < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp,
            '-data_ref',
            500,
            pg * 500,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const x of lote) {
          nCusto++
          prods[String(x.getInt('codprod'))] = true
          datas[String(x.getString('data_ref') || '').slice(0, 7)] = true
        }
        if (lote.length < 500) break
        pg++
      }

      /* quantos produtos de dez/2026 ficaram sem custo na data? */
      let prodMes = 0
      let custoZero = 0
      let pg2 = 0
      while (pg2 < 12) {
        let lote2 = []
        try {
          lote2 = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202612' && codemp = " + emp,
            'id',
            1000,
            pg2 * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote2 || !lote2.length) break
        for (const x of lote2) {
          prodMes++
          const c = Number(x.getFloat('custo')) || 0
          if (c <= 0.01) custoZero++
        }
        if (lote2.length < 1000) break
        pg2++
      }

      out.push({
        emp: emp,
        amostra_custo: nCusto,
        produtos_distintos: Object.keys(prods).length,
        meses_com_custo: Object.keys(datas).sort(),
        prod_dez: prodMes,
        prod_sem_custo: custoZero,
        pct_sem_custo: prodMes ? Math.round((custoZero / prodMes) * 10000) / 100 : null,
      })
    }

    throw new Error('CUSTO_DENSIDADE::' + JSON.stringify(out))
  },
  function (app) {},
)
