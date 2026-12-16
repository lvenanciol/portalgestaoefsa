/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 3 — por que o rodapé do N2 e do N3 divergem do N1 (16/12/2026)
 * ====================================================================
 * Só leitura. Duas perguntas:
 *  1) alguma linha do N2 de HORTIFRUTI vem com `cmv_mes` nulo? (o rodapé
 *     reconstrói custo como fat × cmv/100 — linha nula soma fat e nenhum custo)
 *  2) o N3 de BOVINO soma custo da base (`produto_metricas.custo`) ou
 *     recalcula por `casafruti_custo`? Comparo os dois por produto.
 */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    /* 1) N2 de HORTIFRUTI: cmv_mes de cada uma das 6 linhas */
    try {
      const l = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
        'codgrupo',
        100,
        0,
      )
      const cus = {}
      try {
        const lc = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
          'codgrupo',
          100,
          0,
        )
        for (const rc of lc) {
          const k = String(rc.getInt('codgrupo'))
          cus[k] = (cus[k] || 0) + (Number(rc.getFloat('custo_mes')) || 0)
        }
      } catch (_) {}
      out.n2_horti_linhas = l.map(function (r) {
        const k = String(r.getInt('codgrupo'))
        return {
          cod: r.getInt('codgrupo'),
          n: String(r.getString('grupo') || '').slice(0, 12),
          fat: Math.round((Number(r.getFloat('fat_mes')) || 0) * 100) / 100,
          cus: Math.round((cus[k] || 0) * 100) / 100,
        }
      })
    } catch (e) {
      out.n2_horti_linhas = 'erro ' + String(e).slice(0, 70)
    }

    /* 2) BOVINO: base × recálculo por casafruti_custo */
    try {
      let pg = 0
      let somaBase = 0
      let somaQtd = 0
      let n = 0
      const prods = []
      while (pg < 30) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "' && codgrupo = 100200",
          '',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          somaBase += Number(r.getFloat('custo')) || 0
          somaQtd += Number(r.getFloat('qtd')) || 0
          n++
          if (prods.length < 400) {
            prods.push({
              cod: r.getInt('codprod') || r.getInt('produto'),
              qtd: Number(r.getFloat('qtd')) || 0,
              cus: Number(r.getFloat('custo')) || 0,
              fat: Number(r.getFloat('fat')) || 0,
            })
          }
        }
        if (lote.length < 1000) break
        pg++
      }
      out.bovino_base = {
        n: n,
        custo: Math.round(somaBase * 100) / 100,
        qtd: Math.round(somaQtd * 100) / 100,
        cusMed: somaQtd ? Math.round((somaBase / somaQtd) * 100) / 100 : null,
      }

      /* custo pela régua do N3: casafruti_custo, data_ref mais recente <= 2026-12-31 */
      let somaN3 = 0
      let comCustoN3 = 0
      let semCustoN3 = 0
      try {
        for (const p of prods) {
          let achou = 0
          try {
            const reg = app.findRecordsByFilter(
              'casafruti_custo',
              'codprod = ' + p.cod + " && data_ref <= '2026-12-31'",
              '-data_ref',
              1,
              0,
            )
            if (reg && reg.length) achou = Number(reg[0].getFloat('cussemicm')) || 0
          } catch (_) {}
          if (achou > 0.01) {
            comCustoN3++
            somaN3 += achou * p.qtd
          } else {
            semCustoN3++
            somaN3 += p.cus
          }
        }
      } catch (e) {
        out.erroN3 = String(e).slice(0, 70)
      }
      out.bovino_n3_recalc = {
        amostra: prods.length,
        custo: Math.round(somaN3 * 100) / 100,
        comCusto: comCustoN3,
        semCusto: semCustoN3,
      }
      out.bovino_produtos_amostra = prods.slice(0, 3)
    } catch (e) {
      out.bovino_base = 'erro ' + String(e).slice(0, 70)
    }

    /* 3) quantas linhas de grupo_metricas do periodo têm cmv/grupo sem custo */
    try {
      const pais = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'pai'",
        'codgrupo',
        200,
        0,
      )
      out.n1_linhas = pais.length
    } catch (_) {}

    throw new Error('SONDA3::' + JSON.stringify(out))
  },
  function (app) {},
)
