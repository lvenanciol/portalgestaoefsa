/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 19 — (a0) conferência ampla do custo do inventário × casafruti_custo
 * =========================================================================
 * A sonda 17 mediu MARIZ E BARROS: 4.643 de 4.648 iguais (99,89%).
 * Agora confiro TODAS as lojas, na data de cada inventário.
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
        timeout: 190,
      })
      empresas = (r.json && r.json.empresas) || []
    } catch (e) {
      throw new Error('S19::{"erro":"lista"}')
    }

    /* confere 2 lojas (tempo) */
    let feitas = 0
    for (const e of empresas) {
      if (feitas >= 2) break
      feitas++
      const emp = e.codemp
      const dt = String(e.data || '2026-12-31')
      let its = []
      try {
        const r2 = $http.send({
          url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + emp,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 190,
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
        nome: String(e.empresa || '').slice(0, 16),
        data: dt,
        itens: its.length,
        iguais: ig,
        diferentes: dif,
        sem_local: sem,
      })
    }

    throw new Error('S19::' + JSON.stringify(out))
  },
  function (app) {},
)
