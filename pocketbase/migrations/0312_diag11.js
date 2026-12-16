/// <reference path="../pb_data/types.d.ts" />
/** CD RJ: quantos itens do inventario tem custo na base agora? Só leitura. */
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

    /* dos 716 sem custo: quais codprod sao? testa 5 deles na base */
    const semCusto = []
    for (const it of its) {
      const cu = Number(it.custo_unit) || 0
      if (cu > 0) continue
      let temNaBase = false
      try {
        const reg = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + it.codprod + ' && codemp = ' + EMP,
          '-data_ref',
          1,
          0,
        )
        temNaBase = !!(reg && reg.length)
      } catch (_) {}
      if (semCusto.length < 6) {
        semCusto.push({
          cod: it.codprod,
          n: String(it.descrprod || '').slice(0, 16),
          temNaBase: temNaBase,
          qtd: it.saldo_final,
        })
      }
    }
    out.itens = its.length
    out.sem_custo_amostra = semCusto
    throw new Error('R::' + JSON.stringify(out))
  },
  function (app) {},
)
