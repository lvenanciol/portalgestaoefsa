/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — ESTADO DA CARGA DE DEZEMBRO E O QUE FALTA (14/12/2026)
 * =============================================================
 * Mede: quanto de dezembro está gravado, por loja, e se a empresa 14 tem
 * dado. Não altera nada. APAGAR DEPOIS DE LER.
 */
migrate(
  function (app) {
    const out = { porLoja: {}, empresas14: null }
    const per = '202612'

    try {
      const porEmp = {}
      let pag = 0
      let total = 0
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
          const ce = String(x.getInt('codemp'))
          if (!porEmp[ce]) porEmp[ce] = { linhas: 0, fat: 0, custo: 0, ultima: '' }
          porEmp[ce].linhas++
          porEmp[ce].fat += Number(x.getFloat('fat')) || 0
          porEmp[ce].custo += Number(x.getFloat('custo')) || 0
          const up = String(x.getString('updated') || '')
          if (up > porEmp[ce].ultima) porEmp[ce].ultima = up.slice(0, 16)
          total++
        }
        if (lote.length < 1000) break
        pag++
      }
      for (const k in porEmp) {
        out.porLoja[k] = {
          linhas: porEmp[k].linhas,
          fat: Math.round(porEmp[k].fat * 100) / 100,
          custo: Math.round(porEmp[k].custo * 100) / 100,
          updated: porEmp[k].ultima,
        }
      }
      out.total_linhas = total
      out.lojas = Object.keys(porEmp).length
    } catch (e) {
      out.erro = String(e).slice(0, 100)
    }

    /* marca da carga de out+nov, para saber se o cron travou */
    try {
      const m = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_carga_out_nov_2026',
      })
      out.marca_carga_on = m ? m.getString('gerado_em') : 'ausente'
    } catch (_) {
      out.marca_carga_on = 'ausente'
    }

    throw new Error('SONDA_DEZ::' + JSON.stringify(out))
  },
  function (app) {},
)
