/**
 * SONDA TEMPORARIA — confere se o emblema JPEG da colecao `logomarcas` esta
 * sendo lido do disco do pod (o caminho de storage) e devolve tamanho + tipo.
 * GET /backend/v1/zz-sonda-emblema
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-emblema',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = { etapas: [] }
    const regM = $app.findFirstRecordByFilter('logomarcas', "empresa = 'Casafruti'")
    out.registro = regM ? regM.id : null
    out.collectionId = regM ? regM.collection().id : null
    out.campos = regM
      ? {
          logo_jpeg: regM.getString('logo_jpeg'),
          logo: regM.getString('logo'),
          emblema: regM.getString('emblema'),
        }
      : null
    const arq = regM
      ? String(regM.getString('logo_jpeg') || regM.getString('logo') || regM.getString('emblema'))
      : ''
    out.arquivo = arq
    const caminho =
      $app.dataDir() +
      '/storage/' +
      (regM ? regM.collection().id : '') +
      '/' +
      (regM ? regM.id : '') +
      '/' +
      arq
    out.caminho = caminho
    try {
      const f = $filesystem.fileFromPath(caminho)
      const rd = f.reader.open()
      const buf = []
      /* o parâmetro do read é BUFFER, não número (medido 25/12) */
      const balde = new ArrayBuffer(8192)
      let rr = rd.read(balde)
      while (rr && rr[0] > 0) {
        const n = rr[0]
        const v = new Uint8Array(balde, 0, n)
        for (let i = 0; i < n; i++) buf.push(v[i])
        if (n < 8192) break
        rr = rd.read(balde)
      }
      try {
        rd.close()
      } catch (_) {}
      out.lidos = buf.length
      /* assinatura do arquivo: FFD8 = JPEG, 8950 = PNG */
      out.assinatura =
        buf.length > 1 ? ('0x' + buf[0].toString(16) + buf[1].toString(16)).toUpperCase() : null
      out.ehJpeg = buf[0] === 0xff && buf[1] === 0xd8
    } catch (err) {
      out.erro = String(err).slice(0, 200)
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
