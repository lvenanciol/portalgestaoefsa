/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA da etapa 1: o detalhe do Estoque devolve o custo da base local.
 * Compara o custo de itens da rota com o valor em casafruti_custo.
 */
migrate(
  function (app) {
    const out = {}
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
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
        url: pbUrl + '/backend/v1/casafruti/estoques?empresa=1&cobertura=0',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      ms = new Date().getTime() - t
      j = r.json || {}
    } catch (e) {
      throw new Error('P::{"erro":"' + String(e).slice(0, 50) + '"}')
    }

    const itens = j.itens || []
    out.ms = ms
    out.itens = itens.length
    out.chaves = Object.keys(j).slice(0, 10)

    /* amostra: custo da rota x custo da base */
    const am = []
    let iguais = 0
    let total = 0
    for (let i = 0; i < itens.length && am.length < 8; i++) {
      const it = itens[i]
      if (!it || !it.codprod) continue
      let base = null
      try {
        const reg = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + it.codprod + ' && codemp = ' + (it.codemp || 1),
          '-data_ref',
          1,
          0,
        )
        if (reg && reg.length) base = Number(reg[0].getFloat('cussemicm')) || 0
      } catch (_) {}
      if (base === null) continue
      total++
      const rota = Number(it.custo) || 0
      const igual = Math.abs(rota - base) < 0.01
      if (igual) iguais++
      if (am.length < 8) {
        am.push({
          cod: it.codprod,
          rota: Math.round(rota * 10000) / 10000,
          base: Math.round(base * 10000) / 10000,
          igual: igual,
        })
      }
    }
    out.amostra = am
    out.iguais = iguais
    out.total = total

    /* quantos itens tem custo e o valor total */
    let comCusto = 0
    let semC = 0
    let vTot = 0
    for (const it of itens) {
      if (Number(it.custo) > 0.01) comCusto++
      else semC++
      vTot += Number(it.valor_estoque) || 0
    }
    out.custo = { com: comCusto, sem: semC }
    out.valor_total = Math.round(vTot * 100) / 100

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
