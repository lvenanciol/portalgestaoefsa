/**
 * SONDA TEMPORARIA - por que nota=1 e por que 331 erros de gravacao.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const per = '202612'
    /* 1) as entradas gravadas sem nomeparc */
    const sem = []
    let pg = 0
    let total = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_entrada_nf',
          "periodo = '" + per + "'",
          'codemp,codprod,data_ref',
          1000,
          pg * 1000,
        )
      } catch (err) {
        return e.json(500, { erro: String(err).slice(0, 160) })
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        total++
        const np = String(r.getString('nomeparc') || '')
        if (!np && sem.length < 8) {
          sem.push({
            e: r.getInt('codemp'),
            p: r.getInt('codprod'),
            d: r.getString('data_ref'),
            n: r.getInt('nunotas'),
            cp: r.getInt('codparc'),
            ch: String(r.getString('chavenf') || ''),
            top: r.getInt('codtipoper'),
          })
        }
      }
      if (lote.length < 1000) break
      pg++
    }
    /* 2) quantos sem nomeparc e quantos com nunotas=1 */
    let semNome = 0
    let nota1 = 0
    pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_entrada_nf',
          "periodo = '" + per + "' && (nomeparc = '' || nomeparc = null)",
          'id',
          1000,
          0,
        )
      } catch (_) {
        break
      }
      semNome = (lote || []).length
      break
    }
    return e.json(200, { total: total, sem_nome_amostra: sem, sem_nome_total: semNome })
  },
  $apis.requireAuth(),
)
