/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA TEMPORÁRIA — MEDIÇÃO DO CMV POR NÍVEL (14/12/2026)
 * =======================================================
 * Não altera nada. Lê o estado atual e devolve o retrato no erro da migration,
 * que é o único canal de leitura quando não há login pelo terminal.
 *
 * Mede, para 202611 e 202612 e para a rede inteira (todas as lojas):
 *   N3 = Σ custo ÷ Σ fat   de `casafruti_produto_metricas`   (origem primária)
 *   N2 = Σ custo ÷ Σ fat   de `casafruti_grupo_metricas` nivel='filho'
 *                            + custo de `casafruti_cmv_grupo` nivel='filho'
 *   N1 = Σ custo ÷ Σ fat   de `casafruti_grupo_metricas` nivel='pai'
 *                            + custo de `casafruti_cmv_grupo` nivel='pai'
 *
 * Se N1 ≠ N3, o % do card e do rodapé nunca vão fechar — é o defeito que o
 * dono reportou (13,45% no card × 26,95% no N1).
 *
 * APAGAR ESTA MIGRATION DEPOIS DE LER O RESULTADO.
 */
migrate(
  function (app) {
    const out = {}

    function pct(custo, fat) {
      if (!fat) return null
      return Math.round((custo / fat) * 10000) / 100
    }

    for (const per of ['202611', '202612']) {
      const r = { per: per }

      /* ---------- N3: produto_metricas (origem primária) ---------- */
      try {
        let custo = 0
        let fat = 0
        let qtd = 0
        let linhas = 0
        let pag = 0
        while (pag < 60) {
          const lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "'",
            'id',
            1000,
            pag * 1000,
          )
          if (!lote || !lote.length) break
          for (const x of lote) {
            custo += Number(x.getFloat('custo')) || 0
            fat += Number(x.getFloat('fat')) || 0
            qtd += Number(x.getFloat('qtd')) || 0
            linhas++
          }
          if (lote.length < 1000) break
          pag++
        }
        r.N3 = {
          custo: Math.round(custo * 100) / 100,
          fat: Math.round(fat * 100) / 100,
          pct: pct(custo, fat),
          linhas: linhas,
          qtd: Math.round(qtd),
        }
      } catch (e) {
        r.N3 = { erro: String(e).slice(0, 90) }
      }

      /* ---------- N1 e N2: grupo_metricas (fat) + cmv_grupo (custo) ---------- */
      for (const niv of ['pai', 'filho']) {
        try {
          let fat = 0
          let qtd = 0
          let linhas = 0
          let pag = 0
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
              fat += Number(x.getFloat('fat_mes')) || 0
              qtd += Number(x.getFloat('qtd_mes')) || 0
              linhas++
            }
            if (lote.length < 1000) break
            pag++
          }

          let custo = 0
          let linhasC = 0
          let qtdC = 0
          pag = 0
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
              custo += Number(x.getFloat('custo_mes')) || 0
              qtdC += Number(x.getFloat('qtd_mes')) || 0
              linhasC++
            }
            if (lote.length < 1000) break
            pag++
          }

          r[niv === 'pai' ? 'N1' : 'N2'] = {
            custo: Math.round(custo * 100) / 100,
            fat: Math.round(fat * 100) / 100,
            pct: pct(custo, fat),
            linhasFat: linhas,
            linhasCusto: linhasC,
            qtdFat: Math.round(qtd),
            qtdCusto: Math.round(qtdC),
          }
        } catch (e) {
          r[niv === 'pai' ? 'N1' : 'N2'] = { erro: String(e).slice(0, 90) }
        }
      }

      out[per] = r
    }

    throw new Error('SONDA_CMV::' + JSON.stringify(out))
  },
  function (app) {
    // nada a desfazer
  },
)
