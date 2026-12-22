/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — conta os alvos do cron ampliado. Remover. */
routerAdd('GET', '/backend/v1/zz/alvos', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const t0 = Date.now()
  const hist = $app.findRecordsByFilter('casafruti_estoque_hist', '', 'codemp,-data_ref', 2000, 0)
  const ultPor = {}
  for (const h of hist) {
    const ce = h.getInt('codemp')
    const tp = h.getString('tipo_estoque')
    if (tp !== 'mensal' && tp !== 'contagem') continue
    if (!ultPor[ce]) ultPor[ce] = {}
    if (ultPor[ce][tp]) continue
    ultPor[ce][tp] = {
      data: String(h.get('data_ref')).slice(0, 10),
      periodo: h.getString('periodo'),
    }
  }
  const base = String($secrets.get('PB_INSTANCE_URL') || '')
  const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  const detalhe = []
  let total = 0
  for (const ce of Object.keys(ultPor)) {
    const vistas = {}
    for (const tp of ['mensal', 'contagem']) {
      const u = ultPor[ce][tp]
      if (!u || vistas[u.data]) continue
      vistas[u.data] = 1
      let subs = []
      try {
        let pg = 1
        while (pg <= 6) {
          const r = $http.send({
            url:
              base +
              '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
              pg +
              '&fields=codgrupo&filter=' +
              encodeURIComponent('codemp=' + ce + ' && periodo="' + u.periodo + '" && sequencia=2'),
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 60,
          })
          const it = (r.json && r.json.items) || []
          if (!it.length) break
          for (const x of it) if (x.codgrupo) subs.push(x.codgrupo)
          if (it.length < 1000) break
          pg++
        }
      } catch (_) {}
      const uniq = {}
      for (const s of subs) uniq[String(s)] = 1
      const n = Object.keys(uniq).length
      total += n
      detalhe.push({ emp: Number(ce), tipo: tp, data: u.data, per: u.periodo, subs: n })
    }
  }
  detalhe.sort(function (a, b) {
    return b.subs - a.subs
  })
  return e.json(200, { ok: true, ms: Date.now() - t0, totalAlvos: total, porLoja: detalhe })
})
