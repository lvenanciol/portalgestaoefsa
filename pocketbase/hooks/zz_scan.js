/**
 * SONDA TEMPORARIA - testa leitura de um hook.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-scan',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const base = '/data/portal-de-gestao-executivo-b4d94/pb_hooks'
    const out = { testes: [] }
    for (const nm of [
      'casafruti_estoques.pb.src.js',
      'casafruti_custo_cfsa.pb.src.js',
      'alertas_gestao.pb.src.js',
    ]) {
      let t = null
      let err = null
      try {
        t = $os.readFile(base + '/' + nm)
      } catch (ex) {
        err = String(ex).slice(0, 160)
      }
      out.testes.push({
        arq: nm,
        tipo: typeof t,
        tamanho: t ? String(t).length : -1,
        erro: err,
        inicio: t ? String(t).slice(0, 120) : '',
        temRouter: t ? String(t).indexOf('routerAdd') : -1,
      })
    }
    try {
      out.cwd = $os.getwd()
    } catch (_) {}
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
