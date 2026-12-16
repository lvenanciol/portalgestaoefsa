/// <reference path="../pb_data/types.d.ts" />
/** SONDA 25 — existe alguma chave de cache do arvore do CMV? Só leitura. */
migrate(
  function (app) {
    const out = { encontradas: [], total_sankhya: 0 }
    try {
      out.total_sankhya = app.countRecords('sankhya_cache')
    } catch (_) {}
    let pg = 0
    const chaves = []
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('sankhya_cache', "chave ~ 'arv'", 'chave', 500, pg * 500)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) chaves.push(r.getString('chave'))
      if (lote.length < 500) break
      pg++
    }
    out.encontradas = chaves.slice(0, 40)
    out.qtd_arv = chaves.length

    /* a chave exata que a rota procura */
    const alvo = 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas'
    try {
      const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: alvo })
      out.alvo_existe = !!r
      if (r) out.alvo_gerado = r.getString('gerado_em')
    } catch (e) {
      out.alvo_existe = false
      out.alvo_erro = String(e).slice(0, 60)
    }

    /* quais chaves existem de fato, por prefixo */
    const prefixos = {}
    for (const c of chaves) {
      const p = String(c).split('_').slice(0, 2).join('_')
      prefixos[p] = (prefixos[p] || 0) + 1
    }
    out.prefixos = prefixos

    throw new Error('S25::' + JSON.stringify(out))
  },
  function (app) {},
)
