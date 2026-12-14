/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA TEMPORÁRIA 2 — O QUE O CARD CMV ESTÁ EXIBINDO (14/12/2026)
 * ===============================================================
 * Lê o cache do card (`casafruti_des8_<ano>_<mes>_todas`) e compara com as
 * duas fontes que os níveis usam, para localizar de onde vem o 13,45%.
 *
 * Não altera nada. APAGAR DEPOIS DE LER.
 */
migrate(
  function (app) {
    const out = {}

    for (const par of [
      { ano: 2026, mes: 12, per: '202612' },
      { ano: 2026, mes: 11, per: '202611' },
    ]) {
      const r = { per: par.per }

      /* ---- o que o CARD tem gravado ---- */
      try {
        const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'casafruti_des8_' + par.ano + '_' + par.mes + '_todas',
        })
        const p = JSON.parse(rec.getString('payload') || '{}')
        r.card = {
          gerado_em: rec.getString('gerado_em'),
          schema_v: p.schema_v,
          kpi_fat: p.kpis ? p.kpis.faturamento : null,
          kpi_custo: p.kpis ? p.kpis.cmv_valor : null,
          kpi_cmv: p.kpis ? p.kpis.cmv_parcial : null,
          lojas: p.lojas ? p.lojas.length : 0,
        }
        // soma das lojas tipo LOJA
        let sf = 0
        let sc = 0
        const detalhe = []
        for (const l of p.lojas || []) {
          if (l.tipo !== 'LOJA') continue
          sf += Number(l.faturamento) || 0
          sc += Number(l.custo) || 0
          detalhe.push({
            emp: l.codemp,
            fat: Math.round((Number(l.faturamento) || 0) * 100) / 100,
            custo: Math.round((Number(l.custo) || 0) * 100) / 100,
            cmv: l.cmv_parcial,
          })
        }
        r.card_soma_lojas = {
          fat: Math.round(sf * 100) / 100,
          custo: Math.round(sc * 100) / 100,
          pct: sf ? Math.round((sc / sf) * 10000) / 100 : null,
          detalhe: detalhe,
        }
      } catch (e) {
        r.card = { erro: String(e).slice(0, 80) }
      }

      /* ---- faturamento de grupo_metricas (o que o RODAPÉ usa) ---- */
      try {
        let fat = 0
        let pag = 0
        let linhas = 0
        while (pag < 40) {
          const lote = app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + par.per + "'",
            'id',
            1000,
            pag * 1000,
          )
          if (!lote || !lote.length) break
          for (const x of lote) {
            if (String(x.getString('nivel')) !== 'pai') continue
            fat += Number(x.getFloat('fat_mes')) || 0
            linhas++
          }
          if (lote.length < 1000) break
          pag++
        }
        r.grupo_metricas_pai = { fat: Math.round(fat * 100) / 100, linhas: linhas }
      } catch (e) {
        r.grupo_metricas_pai = { erro: String(e).slice(0, 80) }
      }

      /* ---- faturamento de produto_metricas (N3) ---- */
      try {
        let fat = 0
        let pag = 0
        let linhas = 0
        while (pag < 80) {
          const lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + par.per + "'",
            'id',
            1000,
            pag * 1000,
          )
          if (!lote || !lote.length) break
          for (const x of lote) {
            fat += Number(x.getFloat('fat')) || 0
            linhas++
          }
          if (lote.length < 1000) break
          pag++
        }
        r.produto_metricas = { fat: Math.round(fat * 100) / 100, linhas: linhas }
      } catch (e) {
        r.produto_metricas = { erro: String(e).slice(0, 80) }
      }

      out[par.per] = r
    }

    throw new Error('SONDA_CARD::' + JSON.stringify(out))
  },
  function (app) {},
)
