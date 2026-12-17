/// <reference path="../pb_data/types.d.ts" />
/**
 * LEVANTAMENTO DE PENDENCIAS — 17/12/2026.
 * Usa o que da para medir no banco, sem varrer tabelas grandes.
 */
migrate(
  function (app) {
    const out = {}

    /* 1) chaves de cache do grupos-arvore: as v11 existem? */
    try {
      let n11 = 0
      let velhas = 0
      let pg = 0
      while (pg < 6) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'sankhya_cache',
            "chave ~ 'casafruti_arv'",
            'chave',
            300,
            pg * 300,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          const c = String(r.getString('chave'))
          if (c.indexOf('casafruti_arv_v11_') === 0) n11++
          else velhas++
        }
        if (lote.length < 300) break
        pg++
      }
      out.cache_arv = { v11: n11, antigas: velhas }
    } catch (e) {
      out.cache_arv = String(e).slice(0, 50)
    }

    /* 2) sonda que ficou sem apagar? (migrations 03xx de sonda) */
    try {
      const ms = app.findRecordsByFilter('_migrations', "file ~ 'sonda'", '-file', 20, 0)
      out.sondas_no_banco = (ms || []).map(function (r) {
        return r.getString('file')
      })
    } catch (_) {
      out.sondas_no_banco = 'sem acesso'
    }

    /* 3) datas impossiveis em casafruti_custo */
    try {
      const ruim = app.findRecordsByFilter(
        'casafruti_custo',
        "data_ref > '2030-01-01'",
        'data_ref',
        5,
        0,
      )
      out.datas_impossiveis = (ruim || []).length
    } catch (_) {
      out.datas_impossiveis = 'erro'
    }

    /* 4) cachos de cache velho do arvore (payload grande = grade) */
    try {
      out.total_sankhya_cache = app.countRecords('sankhya_cache')
    } catch (_) {}

    /* 5) o arv aquecedor: ultima rodada */
    try {
      let ult = null
      let pg2 = 0
      while (pg2 < 4) {
        const lote = app.findRecordsByFilter(
          'sankhya_cache',
          "chave ~ 'casafruti_arv_v11'",
          '-gerado_em',
          50,
          pg2 * 50,
        )
        if (!lote || !lote.length) break
        if (!ult) ult = String(lote[0].getString('gerado_em'))
        if (lote.length < 50) break
        pg2++
      }
      out.arv_mais_recente = ult
    } catch (_) {}

    throw new Error('L::' + JSON.stringify(out))
  },
  function (app) {},
)
