/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DO ITEM (f) E DA COERÊNCIA N1=N2=N3 — 15/12/2026
 * =======================================================
 * O que o dono pediu em (f): "os totais no rodapé do N3 não estão exibindo
 * 'custo méd.' e 'venda méd.'. Verificar e garantir que os totais no rodapé de
 * N1, N2 e N3 possuam valores".
 *
 * O rodapé calcula:
 *     custo méd. = R$ CMV ÷ qtd
 *     venda méd. = R$ Mês ÷ qtd
 *
 * Então a prova é: os três níveis têm `qtd` > 0 depois da recarga? E as três
 * divisões devolvem número?
 *
 * Provo também N1 = N2 = N3 no custo, que é o item (b).
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    /* ---------- N3: produtos ---------- */
    let pg = 0
    let n3 = { n: 0, fat: 0, cus: 0, qtd: 0 }
    while (pg < 80) {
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
        const f = Number(x.getFloat('fat')) || 0
        if (!(f > 0)) continue
        n3.n++
        n3.fat += f
        n3.cus += Number(x.getFloat('custo')) || 0
        n3.qtd += Number(x.getFloat('qtd')) || 0
      }
      if (lote.length < 1000) break
      pg++
    }
    out.N3 = {
      produtos: n3.n,
      fat: Math.round(n3.fat * 100) / 100,
      custo: Math.round(n3.cus * 100) / 100,
      qtd: Math.round(n3.qtd * 100) / 100,
      pct_cmv: n3.fat ? Math.round((n3.cus / n3.fat) * 10000) / 100 : null,
      custo_medio: n3.qtd ? Math.round((n3.cus / n3.qtd) * 100) / 100 : null,
      venda_media: n3.qtd ? Math.round((n3.fat / n3.qtd) * 100) / 100 : null,
    }

    /* ---------- N1 e N2: das derivadas ---------- */
    for (const niv of ['pai', 'filho']) {
      let pgn = 0
      let s = { n: 0, fat: 0, cus: 0, qtd: 0 }
      while (pgn < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + PER + "' && nivel = '" + niv + "'",
            'codgrupo',
            500,
            0,
          )
        } catch (_) {
          break
        }
        for (const x of lote || []) {
          s.n++
          s.fat += Number(x.getFloat('fat_mes')) || 0
          s.qtd += Number(x.getFloat('qtd_mes')) || 0
        }
        break
      }
      pgn = 0
      let cus = 0
      while (pgn < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" + PER + "' && nivel = '" + niv + "'",
            'codgrupo',
            500,
            0,
          )
        } catch (_) {
          break
        }
        for (const x of lote || []) {
          cus += Number(x.getFloat('custo_mes')) || 0
        }
        break
      }
      out[niv === 'pai' ? 'N1' : 'N2'] = {
        linhas: s.n,
        fat: Math.round(s.fat * 100) / 100,
        custo: Math.round(cus * 100) / 100,
        qtd: Math.round(s.qtd * 100) / 100,
        pct_cmv: s.fat ? Math.round((cus / s.fat) * 10000) / 100 : null,
        custo_medio: s.qtd ? Math.round((cus / s.qtd) * 100) / 100 : null,
        venda_media: s.qtd ? Math.round((s.fat / s.qtd) * 100) / 100 : null,
      }
    }

    out.dif_custo_N1_N3 = Math.round((out.N1.custo - out.N3.custo) * 100) / 100
    out.dif_custo_N2_N3 = Math.round((out.N2.custo - out.N3.custo) * 100) / 100
    out.dif_fat_N1_N3 = Math.round((out.N1.fat - out.N3.fat) * 100) / 100

    throw new Error('ITEM_F::' + JSON.stringify(out))
  },
  function (app) {},
)
