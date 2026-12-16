/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA do item (B): o inventario agora le casafruti_custo.
 * Compara o que a rota devolve com os valores que a sonda 32 provou identicos.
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

    let j = {}
    let ms = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      ms = new Date().getTime() - t
      j = r.json || {}
    } catch (e) {
      throw new Error('P::{"erro":"rota"}')
    }

    const itens = j.itens || []
    out.ms = ms
    out.itens = itens.length

    /* os 9 produtos que a sonda 32 provou */
    const esperado = {
      20010679: 894.839,
      791: 8.2934,
      344: 74.0102,
      327: 40.5457,
      11945: 17.3494,
      20680: 9.2832,
      20496: 100.3623,
      202: 10.6024,
      333: 42.5408,
    }
    const comp = []
    for (const it of itens) {
      const e = esperado[it.codprod]
      if (e === undefined) continue
      const v = Number(it.custo_unit) || 0
      comp.push({
        cod: it.codprod,
        rota: Math.round(v * 10000) / 10000,
        esperado: e,
        igual: Math.abs(v - e) < 0.01,
      })
    }
    out.comparacao = comp
    out.iguais = comp.filter(function (x) {
      return x.igual
    }).length
    out.total = comp.length

    /* quantos itens tem custo agora */
    let comCusto = 0
    let semCusto = 0
    for (const it of itens) {
      if (Number(it.custo_unit) > 0.01) comCusto++
      else semCusto++
    }
    out.custo = { com: comCusto, sem: semCusto }

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
