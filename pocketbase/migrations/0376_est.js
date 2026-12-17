/// <reference path="../pb_data/types.d.ts" />
/** Estado da sankhya_cache depois da limpeza. Só leitura. */
migrate(
  function (app) {
    const out = { total: 0, arv_total: 0, arv_v11: 0, arv_antigas: 0, agregado: 0 }
    try {
      out.total = app.countRecords('sankhya_cache')
    } catch (_) {}
    try {
      out.agregado = app.countRecords('casafruti_estoque_agregado')
    } catch (_) {}
    let pg = 0
    const amostra = []
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_arv'", 'chave', 300, 0)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const c = String(r.getString('chave'))
        out.arv_total++
        if (c.indexOf('_v11_') >= 0) out.arv_v11++
        else out.arv_antigas++
        if (amostra.length < 4) amostra.push(c.slice(0, 45))
      }
      if (lote.length < 300) break
      pg++
    }
    out.amostra = amostra
    throw new Error('L::' + JSON.stringify(out))
  },
  function (app) {},
)
