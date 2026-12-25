/** SONDA TEMPORARIA — 25/12/2026. Servicos de escrita do Sankhya via edge. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_svc', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const svc = String(q.svc || '')
  if (!svc) return e.json(400, { erro: 'svc=' })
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
  let corpo = null
  try {
    corpo = JSON.parse(String(q.corpo || '{}'))
  } catch (_) {
    corpo = {}
  }
  try {
    const res = $http.send({
      url: edgeE,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secE },
      body: JSON.stringify({
        op: 'dbExplorer',
        empresa: 'casafruti',
        credenciais: cred,
        payload: { requestBody: { serviceName: svc, requestBody: corpo } },
      }),
      timeout: 120,
    })
    return e.json(200, {
      status: res.statusCode,
      corpo: res.json || String(res.body).slice(0, 700),
    })
  } catch (er) {
    return e.json(200, { erro: String(er).slice(0, 160) })
  }
})
