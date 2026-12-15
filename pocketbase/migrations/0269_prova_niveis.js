/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL — N2 paginado e coerência dos três níveis — 15/12/2026
 * =================================================================
 * A sonda anterior leu N2 com `perPage` 500 numa única página e somou só 500
 * linhas de 971 — o N2 apareceu com R$ 5,8 M contra R$ 8,6 M do N3. Isso era
 * LIMITE DA SONDA, não divergência de dado.
 *
 * Aqui pagina de verdade antes de somar. Sonda que para no teto não prova
 * ausência (e, neste caso, provou uma falsa diferença de R$ 808 mil).
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    const somar = function (colecao, campo, filtro) {
      let pg = 0
      let total = 0
      let linhas = 0
      while (pg < 40) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(colecao, filtro, 'id', 500, pg * 500)
        } catch (e) {
          return { erro: String(e).slice(0, 80) }
        }
        if (!lote || !lote.length) break
        for (const x of lote) {
          total += Number(x.getFloat(campo)) || 0
          linhas++
        }
        if (lote.length < 500) break
        pg++
      }
      return { linhas: linhas, total: Math.round(total * 100) / 100 }
    }

    for (const niv of ['pai', 'filho']) {
      const etiqueta = niv === 'pai' ? 'N1' : 'N2'
      const f = "periodo = '" + PER + "' && nivel = '" + niv + "'"
      const gFat = somar('casafruti_grupo_metricas', 'fat_mes', f)
      const gQtd = somar('casafruti_grupo_metricas', 'qtd_mes', f)
      const cCus = somar('casafruti_cmv_grupo', 'custo_mes', f)
      const cQtd = somar('casafruti_cmv_grupo', 'qtd_mes', f)

      out[etiqueta] = {
        linhas_grupo: gFat.linhas,
        linhas_cmv: cCus.linhas,
        fat: gFat.total,
        custo: cCus.total,
        qtd_fat: gQtd.total,
        qtd_cmv: cQtd.total,
        pct_cmv: gFat.total ? Math.round((cCus.total / gFat.total) * 10000) / 100 : null,
        custo_medio: gQtd.total > 0 ? Math.round((cCus.total / gQtd.total) * 100) / 100 : null,
        venda_media: gQtd.total > 0 ? Math.round((gFat.total / gQtd.total) * 100) / 100 : null,
      }
    }

    throw new Error('N2_OK::' + JSON.stringify(out))
  },
  function (app) {},
)
