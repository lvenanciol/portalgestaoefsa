/// <reference path="../pb_data/types.d.ts" />
/** SONDA 13 — de onde saem os 95,60% do print? Só leitura. */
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

    /* a) nuvem de AVES: os 6 maiores cmv e os 6 maiores fat */
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100100&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const ps = (r.json && r.json.palavras) || []
      const porCmv = ps
        .slice()
        .sort(function (a, b) {
          return (Number(b.cmv_mes) || 0) - (Number(a.cmv_mes) || 0)
        })
        .slice(0, 6)
        .map(function (p) {
          return { n: String(p.palavra || '').slice(0, 26), cmv: p.cmv_mes, fat: p.faturamento_mes }
        })
      const porFat = ps.slice(0, 6).map(function (p) {
        return { n: String(p.palavra || '').slice(0, 26), cmv: p.cmv_mes, fat: p.faturamento_mes }
      })
      out.nuvem = { n: ps.length, top_cmv: porCmv, top_fat: porFat }
    } catch (e) {
      out.nuvem = 'erro ' + String(e).slice(0, 70)
    }

    /* b) a grade de AVES: os 6 maiores fat, com cmv_mes */
    try {
      const r2 = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100100&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      const pr = (r2.json && r2.json.produtos) || []
      out.grade = {
        n: pr.length,
        top6: pr.slice(0, 6).map(function (p) {
          return {
            n: String(p.produto || '').slice(0, 26),
            fat: p.faturamento_mes,
            cus: p.custo_mes,
            cmv: p.cmv_mes,
          }
        }),
      }
    } catch (e) {
      out.grade = 'erro ' + String(e).slice(0, 70)
    }

    throw new Error('S13::' + JSON.stringify(out))
  },
  function (app) {},
)
