/// <reference path="../pb_data/types.d.ts" />
/** CD RJ: quantos itens do inventário já têm custo na base? Só leitura. */
migrate(
  function (app) {
    const out = {}
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const EMP = 11
    const DT = '2026-12-03'

    let its = []
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + EMP,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      its = (r.json && r.json.itens) || []
    } catch (e) {
      throw new Error('R::{"erro":"rota"}')
    }

    let ig = 0
    let dif = 0
    let sem = 0
    for (const it of its) {
      const cu = Number(it.custo_unit) || 0
      if (!(cu > 0)) continue
      let local = null
      try {
        const reg = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + it.codprod + ' && codemp = ' + EMP + " && data_ref <= '" + DT + "'",
          '-data_ref',
          1,
          0,
        )
        if (reg && reg.length) local = Number(reg[0].getFloat('cussemicm')) || 0
      } catch (_) {}
      if (local === null) {
        sem++
        continue
      }
      if (Math.abs(cu - local) < 0.01) ig++
      else dif++
    }
    out.itens = its.length
    out.iguais = ig
    out.dif = dif
    out.sem = sem
    out.pct = its.length ? Math.round((ig / its.length) * 10000) / 100 : 0

    /* quantas linhas de custo existem para a emp 11 */
    try {
      let n = 0
      let pg = 0
      while (pg < 30) {
        const l = app.findRecordsByFilter('casafruti_custo', 'codemp = 11', 'id', 1000, pg * 1000)
        if (!l || !l.length) break
        n += l.length
        if (l.length < 1000) break
        pg++
      }
      out.linhas_custo_emp11 = n
    } catch (_) {}

    throw new Error('R::' + JSON.stringify(out))
  },
  function (app) {},
)
