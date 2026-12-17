/// <reference path="../pb_data/types.d.ts" />
/**
 * CFAT c4 + GRADE9, com os campos REAIS (fat, custo, fat_aa, custo_aa).
 *
 * c4) Em nov/2026, produtos com `fat > 0` e custo 0 / <= 0,01.
 *     A tela mostra 5 desmarcado e 8 marcado — qual e o certo?
 *
 * GRADE9) dez/26 na grade de LOJAS: coluna "R$ A.A" zerada.
 *     Comparo fat_aa de 202612 contra 202512, por loja e nivel 1.
 */
migrate(
  function (app) {
    const out = { frutas: {}, aa: {} }

    /* ---------- c4: FRUTAS em nov/26, por codgrupo de nivel 3 ---------- */
    let codF = null
    try {
      const g = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202611' && nivel = 3",
        'codgrupo',
        20,
        0,
      )
      for (const r of g || []) {
        if (String(r.getString('grupo')).toUpperCase().indexOf('FRUTA') >= 0) {
          codF = r.getInt('codgrupo')
          out.frutas.achado = String(r.getString('grupo'))
          break
        }
      }
    } catch (e) {
      out.frutas.erro = String(e).slice(0, 60)
    }
    out.frutas.cod = codF

    if (codF !== null) {
      let total = 0
      let comVenda = 0
      let cZero = 0
      let cBaixo = 0
      const zeros = []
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
          total++
          const fat = Number(p.getFloat('fat')) || 0
          const cus = Number(p.getFloat('custo')) || 0
          if (fat > 0) {
            comVenda++
            if (cus === 0) {
              cZero++
              if (zeros.length < 15) {
                zeros.push({ cod: p.getInt('codprod'), fat: Math.round(fat * 100) / 100, cus: cus })
              }
            } else if (cus <= 0.01) cBaixo++
          }
        }
        if (lote.length < 500) break
        pg++
      }
      out.frutas = {
        cod: codF,
        nome: out.frutas.achado,
        total_produtos: total,
        com_venda: comVenda,
        custo_exatamente_zero: cZero,
        custo_ate_001: cBaixo,
        RESPOSTA_sem_custo: cZero + cBaixo,
        produtos: zeros,
      }
    }

    /* ---------- GRADE9: fat_aa de dez/26 e nov/26 ---------- */
    for (const per of ['202612', '202611', '202512']) {
      let n = 0
      let soma = 0
      let comValor = 0
      const porLoja = {}
      let pg = 0
      while (pg < 10) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + per + "'",
            'codemp',
            500,
            pg * 500,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          n++
          const v = Number(r.getFloat('fat_aa')) || 0
          soma += v
          if (v > 0) comValor++
          const e = String(r.getInt('codemp'))
          porLoja[e] = Math.round(((porLoja[e] || 0) + v) * 100) / 100
        }
        if (lote.length < 500) break
        pg++
      }
      out.aa[per] = {
        registros: n,
        fat_aa_soma: Math.round(soma * 100) / 100,
        com_valor: comValor,
        por_loja: porLoja,
      }
    }
    throw new Error('M::' + JSON.stringify(out))
  },
  function (app) {},
)
