/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — por que o rodapé do N3 não mostra custo méd. e venda méd.? (15/12)
 * ========================================================================
 * O código do rodapé JÁ está correto desde 14/12:
 *     custo_medio: totais.qtd ? brl(totais.cmv / totais.qtd) : '—'
 *     venda_media: totais.qtd ? brl(totais.mes / totais.qtd) : '—'
 *
 * Se aparece "—" no print, então `totais.qtd` é 0. E `totais.qtd` soma
 * `p.qtd_mes` das linhas do N3.
 *
 * Esta sonda mede: as linhas de `produto_metricas` têm `qtd`? E as de
 * `grupo_metricas` têm `qtd_mes`?
 *
 * Medido antes: `cmv_grupo.qtd_mes = 0` em TODAS as 20 linhas de BOVINO e
 * HORTIFRUTI. Se `qtd` só existe em produto, o rodapé de N1/N2 depende da
 * agregação do produto — que é o que a rota faz em `baseS`.
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    /* 1) qtd nos produtos */
    let pg = 0
    let nProd = 0
    let qtdPos = 0
    let qtdZero = 0
    let somaQtd = 0
    let somaFat = 0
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
        const q = Number(x.getFloat('qtd')) || 0
        nProd++
        somaFat += f
        somaQtd += q
        if (q > 0) qtdPos++
        else qtdZero++
      }
      if (lote.length < 1000) break
      pg++
    }
    out.produtos = {
      com_venda: nProd,
      qtd_positiva: qtdPos,
      qtd_zero: qtdZero,
      soma_qtd: Math.round(somaQtd * 100) / 100,
      soma_fat: Math.round(somaFat * 100) / 100,
      preco_medio: somaQtd ? Math.round((somaFat / somaQtd) * 100) / 100 : null,
    }

    /* 2) qtd nos grupos pai */
    let pgq = 0
    let nPai = 0
    let paiComQtd = 0
    let somaQtdPai = 0
    let somaFatPai = 0
    while (pgq < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        nPai++
        const q = Number(x.getFloat('qtd_mes')) || 0
        somaQtdPai += q
        somaFatPai += Number(x.getFloat('fat_mes')) || 0
        if (q > 0) paiComQtd++
      }
      break
    }
    out.grupos_pai = {
      n: nPai,
      com_qtd: paiComQtd,
      soma_qtd: Math.round(somaQtdPai * 100) / 100,
      soma_fat: Math.round(somaFatPai * 100) / 100,
    }

    /* 3) e no cmv_grupo? */
    let pgc = 0
    let nCmv = 0
    let cmvComQtd = 0
    while (pgc < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        nCmv++
        if ((Number(x.getFloat('qtd_mes')) || 0) > 0) cmvComQtd++
      }
      break
    }
    out.cmv_grupo = { n: nCmv, com_qtd: cmvComQtd }

    throw new Error('QTD::' + JSON.stringify(out))
  },
  function (app) {},
)
