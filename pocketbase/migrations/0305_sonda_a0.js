/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 26 — (a0) custo do inventário × casafruti_custo, TODAS as lojas.
 * Compara na data de cada inventário, com o mesmo critério da rota.
 */
migrate(
  function (app) {
    const out = { lojas: [] }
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

    /* lista de lojas + data do inventário */
    let empresas = []
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?ano=2026&mes=11',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      empresas = (r.json && r.json.empresas) || []
    } catch (e) {
      throw new Error('S26::{"erro":"lista"}')
    }

    for (const e of empresas) {
      const emp = e.codemp
      const dt = String(e.data || '2026-12-31')
      let its = []
      try {
        const r2 = $http.send({
          url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + emp,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 150,
        })
        its = (r2.json && r2.json.itens) || []
      } catch (_) {
        out.lojas.push({ emp: emp, erro: 'timeout' })
        continue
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
            'codprod = ' + it.codprod + ' && codemp = ' + emp + " && data_ref <= '" + dt + "'",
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
      out.lojas.push({
        emp: emp,
        nome: String(e.empresa || '').slice(0, 14),
        data: dt,
        itens: its.length,
        iguais: ig,
        dif: dif,
        sem: sem,
      })
    }
    throw new Error('S26::' + JSON.stringify(out))
  },
  function (app) {},
)
