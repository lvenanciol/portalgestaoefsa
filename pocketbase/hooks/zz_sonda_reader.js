/**
 * SONDA TEMPORARIA - formato do reader do $filesystem.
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
    out.metodosFile = Object.getOwnPropertyNames(Object.getPrototypeOf(f)).slice(0, 20)
    const rd = f.reader.open()
    out.metodosReader = Object.getOwnPropertyNames(Object.getPrototypeOf(rd)).slice(0, 20)
    out.temBytes = typeof rd.bytes
    /* tentativa 1: read com buffer, ver o que retorna */
    try {
      const b = new ArrayBuffer(1024)
      const r1 = rd.read(b)
      out.r1_tipo = Object.prototype.toString.call(r1)
      out.r1_valor =
        typeof r1 === 'object' ? JSON.stringify(r1).slice(0, 200) : String(r1).slice(0, 200)
    } catch (e1) {
      out.r1_erro = String(e1).slice(0, 150)
    }
    /* tentativa 2: ler tudo com readAll ou similar */
    try {
      const rd2 = f.reader.open()
      if (typeof rd2.bytes === 'function') {
        const bb = rd2.bytes()
        out.bytes_tipo = Object.prototype.toString.call(bb)
        out.bytes_len = bb && bb.length !== undefined ? bb.length : null
      }
    } catch (e2) {
      out.bytes_erro = String(e2).slice(0, 150)
    }
    try {
      rd.close()
    } catch (_) {}
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
