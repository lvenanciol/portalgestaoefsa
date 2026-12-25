/** SONDA TEMPORARIA — 25/12/2026. Escrita em TGFCUS: CRUD + loadRecords. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_w1', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const op = String(q.op || 'service')
  let payload = {}
  try {
    payload = JSON.parse(String(q.payload || '{}'))
  } catch (_) {}
  const edgeE = String($secrets.get('PGE_EDGE_URL') || '')
  const secE = String($secrets.get('PGE_PROXY_SECRET') || '')
  let cred = null
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      let cc = {}
      try {
        cc = JSON.parse(cfg.getString('config') || '{}')
      } catch (_) {}
      const limpo = function (v) {
        const s = String(v || '').trim()
        return s && s.indexOf('\u2022') === -1 ? s : ''
      }
      cred = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (_) {}
  try {
    const res = $http.send({
      url: edgeE,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secE },
      body: JSON.stringify({ op: op, empresa: 'casafruti', credenciais: cred, payload: payload }),
      timeout: 120,
    })
    return e.json(200, {
      status: res.statusCode,
      corpo: res.json || String(res.body).slice(0, 900),
    })
  } catch (er) {
    return e.json(200, { erro: String(er).slice(0, 160) })
  }
})
