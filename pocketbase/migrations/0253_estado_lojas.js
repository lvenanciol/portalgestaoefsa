/// <reference path="../pb_data/types.d.ts" />
/**
 * ESTADO DAS LOJAS QUE AINDA TÊM CUSTO BAIXO — 14/12/2026
 * =======================================================
 * A correção do hook (v0.0.2148) só vale para loja RECARREGADA. A loja 12 já
 * foi e saltou de 0,74% para 48,67%. As outras (8, 9, 10, 13, 14) dependem do
 * cron `casafruti_prodmetricas_retomar` (02:20 UTC, uma por noite).
 *
 * Esta sonda mostra o estado de cada uma agora: % de produtos com custo e o
 * % CMV resultante — a régua para conferir o efeito amanhã.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let pg = 0
      let produtos = 0
      let comCusto = 0
      let fat = 0
      let custo = 0
      let ultima = ''

      while (pg < 12) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202612' && codemp = " + emp,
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
          if (u > ultima) ultima = u
        }
        if (lote.length < 1000) break
        pg++
      }

      out.push({
        emp: emp,
        produtos: produtos,
        pct_com_custo: produtos ? Math.round((comCusto / produtos) * 10000) / 100 : null,
        pct_cmv: fat ? Math.round((custo / fat) * 10000) / 100 : null,
        atualizado: ultima.slice(0, 10),
        status:
          fat <= 0
            ? 'sem venda no mes'
            : custo / fat > 0.3
              ? 'ok'
              : comCusto / (produtos || 1) < 0.5
                ? 'AGUARDA RECARGA'
                : 'atencao',
      })
    }

    throw new Error('ESTADO_LOJAS::' + JSON.stringify(out))
  },
  function (app) {},
)
