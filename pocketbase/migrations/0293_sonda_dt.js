/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 17 — (a0) custo do inventário × casafruti_custo NA DATA DO INVENTÁRIO
 * ===========================================================================
 * A sonda anterior comparou com o registro mais recente de `casafruti_custo`,
 * que pode ser de outra data. O inventário de MARIZ E BARROS é de 2026-11-10 —
 * a comparação justa é `data_ref <= 2026-11-10`, pegando o mais próximo.
 */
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
    const EMP = 1
    const DT = '2026-11-10'

    let its = []
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + EMP,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      its = (r.json && r.json.itens) || []
    } catch (e) {
      throw new Error('S17::' + JSON.stringify({ erro: String(e).slice(0, 80) }))
    }
    out.itens = its.length

    let iguais = 0
    let difs = 0
    let semLocal = 0
    const am = []
    for (let i = 0; i < its.length; i++) {
      const it = its[i]
      const cu = Number(it.custo_unit) || 0
      if (!(cu > 0)) continue
      let local = null
      let dataLocal = ''
      try {
        const reg = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + it.codprod + ' && codemp = ' + EMP + " && data_ref <= '" + DT + "'",
          '-data_ref',
          1,
          0,
        )
        if (reg && reg.length) {
          local = Number(reg[0].getFloat('cussemicm')) || 0
          dataLocal = String(reg[0].getString('data_ref') || '')
        }
      } catch (_) {}
      if (local === null) {
        semLocal++
        continue
      }
      const igual = Math.abs(cu - local) < 0.01
      if (igual) iguais++
      else {
        difs++
        if (am.length < 10) {
          am.push({
            cod: it.codprod,
            n: String(it.descrprod || '').slice(0, 16),
            inv: Math.round(cu * 10000) / 10000,
            local: Math.round(local * 10000) / 10000,
            dtLocal: dataLocal,
          })
        }
      }
    }
    out.comparados = { iguais: iguais, diferentes: difs, sem_local: semLocal }
    out.diferencas = am

    throw new Error('S17::' + JSON.stringify(out))
  },
  function (app) {},
)
