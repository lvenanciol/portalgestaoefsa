/// <reference path="../pb_data/types.d.ts" />
/** SONDA 2 — números das ROTAS reais (N1, N2, N3) e do card. Só leitura. */
migrate(
  function (app) {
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
    const out = {}
    const B = pbUrl + '/backend/v1/casafruti'

    const puxa = function (rotulo, url) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 180,
        })
        const j = r.json || {}
        out[rotulo] = {
          http: r.statusCode,
          ms: new Date().getTime() - t,
          total_cmv: j.total_cmv_mes !== undefined ? j.total_cmv_mes : j.cmv_mes,
          total_fat:
            j.total_faturamento_mes !== undefined ? j.total_faturamento_mes : j.faturamento_mes,
          total_custo: j.total_custo_mes !== undefined ? j.total_custo_mes : j.custo_mes,
          chaves: Object.keys(j).slice(0, 22),
          linhas: (j.grupos || j.produtos || []).length,
        }
        /* amostra das 2 primeiras linhas para ver cmv_mes por linha */
        const lista = j.grupos || j.produtos || []
        out[rotulo].amostra = lista.slice(0, 2).map(function (x) {
          return {
            n: String(x.grupo || x.produto || '').slice(0, 14),
            fat: x.faturamento_mes,
            cus: x.custo_mes,
            cmv: x.cmv_mes,
          }
        })
      } catch (e) {
        out[rotulo] = { erro: String(e).slice(0, 90) }
      }
    }

    puxa('N1', B + '/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv')
    puxa('N2_horti', B + '/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv')
    puxa('N2_bovino_pai', B + '/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=100000&tipo=cmv')
    puxa('N3_bovino', B + '/grupo-produtos?ano=2026&mes=12&grupo=100200&tipo=cmv')
    puxa('N3_bebidas', B + '/grupo-produtos?ano=2026&mes=12&grupo=110100&tipo=cmv')

    throw new Error('ROTAS::' + JSON.stringify(out))
  },
  function (app) {},
)
