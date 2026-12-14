/// <reference path="../pb_data/types.d.ts" />
/**
 * RÉGUA DE DEPOIS — emp12 DEZ/2026 (14/12/2026)
 * =============================================
 * ANTES (sonda 0247, medido): 6.155 produtos · 19 com custo · fat
 * R$ 863.229,30 · custo R$ 6.396,69 · **0,74%**.
 *
 * A recarga rodou com a correção de v0.0.2148 (a consulta ao ERP não
 * sobrescreve mais com zero o custo da tabela local). Esta sonda lê o mesmo
 * retrato para comparar.
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const out = []
    for (const EMP of [12, 8, 13]) {
      let pg = 0
      let produtos = 0
      let comCusto = 0
      let fat = 0
      let custo = 0
      let ultimaAtualizacao = ''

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
          const u = String(x.getString('updated') || '')
          if (u > ultimaAtualizacao) ultimaAtualizacao = u
        }
        if (lote.length < 1000) break
        pg++
      }

      out.push({
        emp: EMP,
        produtos: produtos,
        com_custo: comCusto,
        pct_prod_com_custo: produtos ? Math.round((comCusto / produtos) * 10000) / 100 : null,
        fat: Math.round(fat * 100) / 100,
        custo: Math.round(custo * 100) / 100,
        pct_cmv: fat ? Math.round((custo / fat) * 10000) / 100 : null,
        atualizado_em: ultimaAtualizacao.slice(0, 19),
      })
    }
    throw new Error('DEPOIS::' + JSON.stringify(out))
  },
  function (app) {},
)
