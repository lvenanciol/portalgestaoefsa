/// <reference path="../pb_data/types.d.ts" />
/**
 * CFAT c4 — a contagem por PRODUTO DISTINTO, nao por linha.
 *
 * O print desmarcado mostra 5 e marcado mostra 8. A tabela tem 14 LINHAS com
 * custo 0, mas com codprod repetido (uma linha por LOJA). Conto distinto.
 */
migrate(
  function (app) {
    const out = { frutas: {} }
    const codF = 10100
    const vistos = {}
    let linhas = 0
    let comVenda = 0
    let cZero = 0
    let cBaixo = 0
    const zeros = {}
    let pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202611' && codgrupo = " + codF,
          'codprod',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const p of lote) {
        linhas++
        const cp = p.getInt('codprod')
        const fat = Number(p.getFloat('fat')) || 0
        const cus = Number(p.getFloat('custo')) || 0
        if (!vistos[cp]) vistos[cp] = { fat: 0, cus: 0 }
        vistos[cp].fat += fat
        if (cus > (vistos[cp].cus || 0)) vistos[cp].cus = cus
      }
      if (lote.length < 500) break
      pg++
    }
    const ids = Object.keys(vistos)
    for (const k of ids) {
      const v = vistos[k]
      if (v.fat > 0) {
        comVenda++
        if (v.cus === 0) {
          cZero++
          zeros[k] = Math.round(v.fat * 100) / 100
        } else if (v.cus <= 0.01) cBaixo++
      }
    }
    out.frutas = {
      linhas_na_tabela: linhas,
      produtos_distintos: ids.length,
      com_venda: comVenda,
      custo_zero_distintos: cZero,
      custo_ate_001: cBaixo,
      RESPOSTA: cZero + cBaixo,
      produtos: zeros,
    }
    throw new Error('D::' + JSON.stringify(out))
  },
  function (app) {},
)
