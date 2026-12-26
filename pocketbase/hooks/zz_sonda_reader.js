/**
 * SONDA TEMPORARIA - prova de leitura do JPEG.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-reader',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {}
    const regM = $app.findFirstRecordByFilter('logomarcas', "empresa = 'Casafruti'")
    const arq = String(regM.getString('logo_jpeg'))
    const caminho = $app.dataDir() + '/storage/' + regM.collection().id + '/' + regM.id + '/' + arq
    const f = $filesystem.fileFromPath(caminho)
    const rd = f.reader.open()
    const buf = []
    const balde = new Uint8Array(8192)
    let total = 0
    while (true) {
      const n = rd.read(balde)
      if (!n || n <= 0) break
      for (let i = 0; i < n; i++) buf.push(balde[i])
      total += n
      if (n < 8192) break
    }
    try {
      rd.close()
    } catch (_) {}
    out.lidos = total
    out.primeiros = buf.slice(0, 4)
    out.ehJpeg = buf[0] === 0xff && buf[1] === 0xd8
    out.ehPng = buf[0] === 0x89 && buf[1] === 0x50
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
