/**
 * SONDA TEMPORARIA - confere a colecao casafruti_entrada_nf.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-chk',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {}
    try {
      const col = $app.findCollectionByNameOrId('casafruti_entrada_nf')
      out.collectionId = col.id
      out.campos = []
      const fs = col.fields || []
      for (let i = 0; i < fs.length; i++) out.campos.push(fs[i].name)
    } catch (err) {
      out.erroCol = String(err).slice(0, 200)
    }
    try {
      const rs = $app.findRecordsByFilter('casafruti_entrada_nf', "periodo = '202612'", 'id', 2, 0)
      out.amostra = []
      for (const r of rs || []) {
        out.amostra.push({
          codemp: r.getInt('codemp'),
          codprod: r.getInt('codprod'),
          data: r.getString('data_ref'),
          top: r.getInt('codtipoper'),
          tipomov: r.getString('tipomov'),
        })
      }
    } catch (err2) {
      out.erroAmostra = String(err2).slice(0, 200)
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
