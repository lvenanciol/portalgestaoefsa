/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA FINAL — O CMV CONVERGE? (14/12/2026)
 * =========================================
 * Mede, com a REGRA NOVA, o mesmo número pelos quatro caminhos.
 * Não altera nada. APAGAR DEPOIS DE LER.
 */
migrate(
  function (app) {
    const out = {}

    function pct(c, f) {
      return f ? Math.round((c / f) * 10000) / 100 : null
    }

    for (const per of ['202611', '202612']) {
      const r = {}

      /* N3 + card: produto_metricas (mesma tabela) */
      try {
        let c = 0
        let f = 0
        let pag = 0
        while (pag < 80) {
          const lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "'",
            'id',
            1000,
            pag * 1000,
          )
          if (!lote || !lote.length) break
          for (const x of lote) {
            c += Number(x.getFloat('custo')) || 0
            f += Number(x.getFloat('fat')) || 0
          }
          if (lote.length < 1000) break
          pag++
        }
        r.N3_e_card = {
          custo: Math.round(c * 100) / 100,
          fat: Math.round(f * 100) / 100,
          pct: pct(c, f),
        }
      } catch (e) {
        r.N3_e_card = { erro: String(e).slice(0, 70) }
      }

      /* N1 e N2: cmv_grupo (custo) + grupo_metricas (fat) */
      for (const niv of ['pai', 'filho']) {
        try {
          let c = 0
          let pag = 0
          while (pag < 40) {
            const lote = app.findRecordsByFilter(
              'casafruti_cmv_grupo',
              "periodo = '" + per + "'",
              'id',
              1000,
              pag * 1000,
            )
            if (!lote || !lote.length) break
            for (const x of lote) {
              if (String(x.getString('nivel')) !== niv) continue
              c += Number(x.getFloat('custo_mes')) || 0
            }
            if (lote.length < 1000) break
            pag++
          }
          let f = 0
          pag = 0
          while (pag < 40) {
            const lote = app.findRecordsByFilter(
              'casafruti_grupo_metricas',
              "periodo = '" + per + "'",
              'id',
              1000,
              pag * 1000,
            )
            if (!lote || !lote.length) break
            for (const x of lote) {
              if (String(x.getString('nivel')) !== niv) continue
              f += Number(x.getFloat('fat_mes')) || 0
            }
            if (lote.length < 1000) break
            pag++
          }
          r[niv === 'pai' ? 'N1' : 'N2'] = {
            custo: Math.round(c * 100) / 100,
            fat: Math.round(f * 100) / 100,
            pct: pct(c, f),
          }
        } catch (e) {
          r[niv === 'pai' ? 'N1' : 'N2'] = { erro: String(e).slice(0, 70) }
        }
      }

      out[per] = r
    }

    throw new Error('SONDA_CONV::' + JSON.stringify(out))
  },
  function (app) {},
)
