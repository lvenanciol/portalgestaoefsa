/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const periodo = '202612'
    const out = {}

    /* 1. o pre-filtro completo, em laço, como no hook */
    const cand = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo <= 0.01 && fat > 0',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) cand[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
      out.cand = Object.keys(cand).length
    } catch (err) {
      out.candErro = String(err).slice(0, 200)
    }

    /* 2. o temMetrica em laço (4 páginas) */
    const tm = {}
    try {
      let off = 0
      let pgs = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo > 0.01',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) tm[String(r.getInt('codprod'))] = 1
        off += rs.length
        pgs++
        if (rs.length < 1000) break
      }
      out.tm = Object.keys(tm).length
      out.pgs = pgs
    } catch (err) {
      out.tmErro = String(err).slice(0, 200)
    }

    /* 3. o bloco de custo com os candidatos REAIS */
    const alvo = Object.keys(cand).map(function (x) {
      return Number(x)
    })
    out.alvo = alvo.length
    const mapa = {}
    for (let i = 0; i < alvo.length; i += 40) {
      const bloco = alvo.slice(i, i + 40)
      const or = []
      for (const c of bloco) or.push('codprod = ' + Number(c))
      const filtro = '(' + or.join(' || ') + ') && codemp = ' + Number(emp)
      try {
        let pg = 1
        while (pg <= 10) {
          const rs = $app.findRecordsByFilter(
            'casafruti_custo',
            filtro,
            '-data_ref',
            1000,
            (pg - 1) * 1000,
          )
          if (!rs || !rs.length) break
          for (const r of rs) {
            const cp = String(r.getInt('codprod'))
            if (mapa[cp] === undefined) mapa[cp] = r.getFloat('cussemicm') || 0
          }
          let faltam = 0
          for (const c of bloco) if (mapa[String(c)] === undefined) faltam++
          if (faltam === 0) break
          if (rs.length < 1000) break
          pg++
        }
      } catch (err) {
        out['blocoErro' + i] = String(err).slice(0, 200)
      }
    }
    out.mapa = Object.keys(mapa).length
    out.semCusto = alvo.length - Object.keys(mapa).length
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
