/**
 * SONDA TEMPORARIA - confere o data-uri do emblema no HTML do alerta.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-html',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {}
    const regM = $app.findFirstRecordByFilter('logomarcas', "empresa = 'Casafruti'")
    const arq = String(regM.getString('logo_jpeg'))
    const caminho = $app.dataDir() + '/storage/' + regM.collection().id + '/' + regM.id + '/' + arq
    const f = $filesystem.fileFromPath(caminho)
    const rd = f.reader.open()
    const bufM = []
    const baldeM = new Uint8Array(8192)
    while (true) {
      const nL = rd.read(baldeM)
      if (!nL || nL <= 0) break
      for (let i = 0; i < nL; i++) bufM.push(baldeM[i])
      if (nL < 8192) break
    }
    try {
      rd.close()
    } catch (_) {}
    out.lidos = bufM.length
    out.ehJpeg = bufM[0] === 0xff && bufM[1] === 0xd8
    /* monta o base64 como o hook faz */
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    let b64 = ''
    for (let iB = 0; iB < bufM.length; iB += 3) {
      const b1 = bufM[iB] & 255
      const b2 = iB + 1 < bufM.length ? bufM[iB + 1] & 255 : 0
      const b3 = iB + 2 < bufM.length ? bufM[iB + 2] & 255 : 0
      b64 += B64[b1 >> 2]
      b64 += B64[((b1 & 3) << 4) | (b2 >> 4)]
      b64 += iB + 1 < bufM.length ? B64[((b2 & 15) << 2) | (b3 >> 6)] : '='
      b64 += iB + 2 < bufM.length ? B64[b3 & 63] : '='
    }
    out.b64_len = b64.length
    out.b64_inicio = b64.slice(0, 24)
    out.data_uri = 'data:image/jpeg;base64,' + b64.slice(0, 24) + '...'
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
