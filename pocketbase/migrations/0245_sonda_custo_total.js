/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 7 — QUANTAS LINHAS DE CUSTO CADA EMPRESA TEM? (14/12/2026)
 * ===============================================================
 * Já provei (sonda 6) que a tabela `casafruti_custo` está SAUDÁVEL em todas
 * as lojas: `cussemicm` presente em 300/300 amostras, média R$ 9-14.
 *
 * Então o custo existe na origem e se perde no meio. Suspeito da CARGA:
 * `?prodmetricas=carga` monta o mapa de custo com
 *
 *     while (pgC < 200) { ... 'codprod, -data_ref' ... 1000 por página }
 *
 * ou seja, no máximo **200 mil linhas por empresa**, ordenadas por `codprod`
 * ASCENDENTE. Se a loja tiver mais que isso, os produtos de código ALTO
 * nunca são lidos e ficam sem custo — e como o corte é por `codprod`, os
 * últimos produtos simplesmente somem.
 *
 * Esta sonda conta as linhas por empresa usando `totalItems` da API (usa
 * índice, resposta em milissegundos), para saber quem passa de 200 mil.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (!pbUrl || pbUrl.indexOf('http') !== 0) {
      pbUrl = ''
      try {
        const st = app.settings()
        const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
        if (host && host.indexOf('http') === 0) {
          const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
          pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
        }
      } catch (_) {}
    }
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let total = -1
      let erro = ''
      try {
        const url =
          pbUrl +
          '/api/collections/casafruti_custo/records?perPage=1&fields=id&filter=' +
          encodeURIComponent('codemp = ' + emp)
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 30,
        })
        if (r.statusCode === 200) {
          const d = r.json || {}
          total = Number(d.totalItems) || 0
        } else {
          erro = 'HTTP ' + r.statusCode
        }
      } catch (e) {
        erro = String(e).slice(0, 60)
      }
      out.push({
        emp: emp,
        linhas: total,
        passa_de_200k: total > 200000 ? 'SIM' : 'nao',
        erro: erro,
      })
    }

    throw new Error('CUSTO_TOTAL::' + JSON.stringify(out))
  },
  function (app) {},
)
