/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 6 — O CUSTO ESTÁ ZERADO NA ORIGEM? (14/12/2026)
 * ====================================================
 * MEDIDO (sonda 4): emp8 99,72% · emp9 99,73% · emp10 99,75% · emp12 99,69%
 * · emp13 99,71% dos produtos de dez/2026 estão SEM custo, contra 27-45% nas
 * lojas 1, 3, 4, 6.
 *
 * A sonda 4 só olhou `produto_metricas`. Falta a origem: em `casafruti_custo`,
 * a coluna que a tela usa é `cussemicm`. Se, para essas cinco lojas, o
 * `cussemicm` vier 0 (ou nulo) do ERP enquanto o `cusmed` tem valor, o
 * problema NÃO é cobertura nem volume — é a COLUNA.
 *
 * Esta sonda mede, por empresa, numa amostra de 300 linhas recentes:
 *   · quantas têm cussemicm > 0
 *   · quantas têm cusmed > 0
 *   · a média de cada uma
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_custo',
          'codemp = ' + emp + " && data_ref <= '2026-12-14' && data_ref >= '2026-10-01'",
          '-data_ref',
          300,
          0,
        )
      } catch (e) {
        out.push({ emp: emp, erro: String(e).slice(0, 60) })
        continue
      }
      if (!lote || !lote.length) {
        out.push({ emp: emp, n: 0 })
        continue
      }

      let semSem = 0
      let semMed = 0
      let somaSem = 0
      let somaMed = 0
      for (const x of lote) {
        const a = Number(x.getFloat('cussemicm')) || 0
        const b = Number(x.getFloat('cusmed')) || 0
        if (a > 0.01) semSem++
        if (b > 0.01) semMed++
        somaSem += a
        somaMed += b
      }
      const n = lote.length
      out.push({
        emp: emp,
        n: n,
        cussemicm_positivo: semSem,
        cusmed_positivo: semMed,
        media_cussemicm: Math.round((somaSem / n) * 100) / 100,
        media_cusmed: Math.round((somaMed / n) * 100) / 100,
      })
    }

    throw new Error('CUSTO_COLUNA::' + JSON.stringify(out))
  },
  function (app) {},
)
