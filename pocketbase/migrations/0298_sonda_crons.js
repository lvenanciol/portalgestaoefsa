/// <reference path="../pb_data/types.d.ts" />
/** SONDA 20 — marca de cada cron e estado real das tabelas. Só leitura. */
migrate(
  function (app) {
    const out = { marcas: {}, tabelas: {} }

    const chaves = [
      'cfat_carga_out_nov_2026',
      'cfat_custo_ponteiro',
      'cfat_prodmetricas_ponteiro',
      'cfat_cmv_ponteiro',
    ]
    for (const k of chaves) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: k })
        out.marcas[k] = {
          gerado_em: r.getString('gerado_em'),
          status: r.getString('status'),
          payload: String(r.getString('payload') || '').slice(0, 120),
        }
      } catch (_) {
        out.marcas[k] = 'ausente'
      }
    }

    /* casafruti_custo: quantas linhas, por empresa, e a mais recente */
    try {
      const tot = app.countRecords('casafruti_custo')
      out.tabelas.custo_total = tot
    } catch (_) {
      out.tabelas.custo_total = 'erro'
    }
    try {
      const rec = app.findRecordsByFilter('casafruti_custo', '', '-data_ref', 1, 0)
      if (rec && rec.length) {
        out.tabelas.custo_ultima_data = rec[0].getString('data_ref')
        out.tabelas.custo_ultima_emp = rec[0].getInt('codemp')
      }
    } catch (_) {}

    /* produto_metricas: out e nov/2026 por empresa */
    try {
      const pm = {}
      for (const per of ['202610', '202611', '202612']) {
        const l = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'codemp',
          1,
          0,
        )
        let n = 0
        try {
          n = app.countRecords(
            'casafruti_produto_metricas',
            // contagem por periodo não aceita string; uso findRecords com teto
          )
        } catch (_) {}
        pm[per] = l && l.length ? 'tem' : 'vazio'
      }
      out.tabelas.prodmetricas = pm
    } catch (e) {
      out.tabelas.prodmetricas = 'erro'
    }

    /* quantas empresas distintas tem em produto_metricas out e nov */
    try {
      const emps = {}
      for (const per of ['202610', '202611']) {
        const s = {}
        let pg = 0
        while (pg < 12) {
          const lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "'",
            'codemp',
            500,
            pg * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) s[r.getInt('codemp')] = 1
          if (lote.length < 500) break
          pg++
        }
        emps[per] = Object.keys(s)
          .map(function (x) {
            return Number(x)
          })
          .sort(function (a, b) {
            return a - b
          })
      }
      out.tabelas.empresas_carregadas = emps
    } catch (_) {}

    throw new Error('S20::' + JSON.stringify(out))
  },
  function (app) {},
)
