/// <reference path="../pb_data/types.d.ts" />
/** PROVA: ?resumo=1 devolve grupos rapido, sem itens. Só leitura. */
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

    /* leve */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=11&resumo=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const j = r.json || {}
      out.leve = {
        ms: new Date().getTime() - t,
        http: r.statusCode,
        resumo_apenas: j.resumo_apenas === true,
        grupos_pai: (j.grupos_pai || []).length,
        grupos_filho: (j.grupos_filho || []).length,
        itens: (j.itens || []).length,
      }
      /* a nuvem do N2 usa est_depois dos grupos pai */
      const gp = (j.grupos_pai || []).slice(0, 4)
      out.amostra_nuvem = gp.map(function (g) {
        return {
          n: String(g.nome || '').slice(0, 16),
          antes: g.est_antes,
          depois: g.est_depois,
        }
      })
    } catch (e) {
      out.leve = { erro: String(e).slice(0, 60) }
    }

    throw new Error('L::' + JSON.stringify(out))
  },
  function (app) {},
)
