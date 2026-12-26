/**
 * SONDA TEMPORARIA - por que a qtd sai 0 no filtro de entrada.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-dbg',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const per = '202612'
    const out = { total: 0, porTipo: {}, porTiponf: {}, com_qtd: 0, sem_tiponf: 0 }
    let pg = 0
    let amostra = []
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
        out.erro = String(err).slice(0, 150)
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        out.total++
        const tm = String(r.getString('tipomov') || '(vazio)')
        out.porTipo[tm] = (out.porTipo[tm] || 0) + 1
        const tn = String(r.getString('tiponf') || '(vazio)')
        out.porTiponf[tn] = (out.porTiponf[tn] || 0) + 1
        if (tn === '(vazio)') out.sem_tiponf++
        if ((Number(r.getFloat('qtd')) || 0) > 0) out.com_qtd++
        if (amostra.length < 5)
          amostra.push({
            e: r.getInt('codemp'),
            p: r.getInt('codprod'),
            d: r.getString('data_ref'),
            q: r.getFloat('qtd'),
            t: r.getInt('codtipoper'),
            tm: r.getString('tipomov'),
            tn: r.getString('tiponf'),
          })
      }
      if (lote.length < 1000) break
      pg++
    }
    out.amostra = amostra
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
