/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/semcusto-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const emp = parseInt(String(q.empresa || '1'), 10)
    const periodo = String(q.periodo || '202612')
    const cods = [21510, 15307, 12481]
    const out = { emp: emp, passos: [] }

    /* replica EXATAMENTE o custoAtual do hook, passo a passo */
    const mapa = {}
    const temCusto = {}
    const candidatos = {}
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
        for (const r of rs) candidatos[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
      out.passos.push('candidatos=' + Object.keys(candidatos).length)
    } catch (err) {
      out.passos.push('candidatos ERRO: ' + String(err).slice(0, 150))
    }

    const temMetrica = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo > 0.01',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) temMetrica[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
      out.passos.push('temMetrica=' + Object.keys(temMetrica).length)
    } catch (err) {
      out.passos.push('temMetrica ERRO: ' + String(err).slice(0, 150))
    }

    /* agora o bloco de custo, com os candidatos reais */
    const alvo = []
    for (const c of cods) {
      const k = String(c)
      if (temMetrica[k] && !candidatos[k]) temCusto[k] = 1
      else alvo.push(c)
    }
    out.passos.push('alvo=' + alvo.length + ' temCusto=' + Object.keys(temCusto).length)

    for (let i = 0; i < alvo.length; i += 40) {
      const bloco = alvo.slice(i, i + 40)
      const or = []
      for (const c of bloco) or.push('codprod = ' + Number(c))
      const filtro = '(' + or.join(' || ') + ') && codemp = ' + Number(emp)
      out.passos.push('filtro[' + i + ']=' + filtro.slice(0, 90))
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
        out.passos.push('bloco[' + i + '] ok mapa=' + Object.keys(mapa).length)
      } catch (err) {
        out.passos.push('bloco[' + i + '] ERRO: ' + String(err).slice(0, 200))
      }
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
