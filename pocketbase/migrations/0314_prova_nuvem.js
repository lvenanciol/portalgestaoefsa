/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA da nuvem do N2: com os campos reais, cada grupo tem valor > 0?
 * Replica exatamente o calculo do componente: depois = estoque_antes + liquido.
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

    let gp = []
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=11&resumo=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      gp = (r.json || {}).grupos_pai || []
    } catch (e) {
      throw new Error('P::{"erro":"rota"}')
    }

    /* o mesmo filtro do componente: valor = depois > 0 */
    const nuvem = []
    for (const x of gp) {
      const ea = Number(x.estoque_antes) || 0
      const lq = Number(x.liquido) || 0
      const depois = ea ? ea + lq : 0
      if (!(depois > 0)) continue
      nuvem.push({
        n: String(x.nome || '').slice(0, 16),
        antes: Math.round(ea * 100) / 100,
        liq: Math.round(lq * 100) / 100,
        depois: Math.round(depois * 100) / 100,
        quebra: x.perc_quebra,
      })
    }
    nuvem.sort(function (a, b) {
      return b.depois - a.depois
    })

    out.grupos_total = gp.length
    out.com_valor = nuvem.length
    out.top6 = nuvem.slice(0, 6)
    /* quantos ficariam VAZIOS pelo campo antigo (est_depois) */
    let vaziosAntigos = 0
    for (const x of gp) {
      if (!(Number(x.est_depois) > 0)) vaziosAntigos++
    }
    out.vazios_com_est_depois = vaziosAntigos

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
