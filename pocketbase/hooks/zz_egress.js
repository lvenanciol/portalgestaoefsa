/** SONDA TEMPORARIA — 25/12/2026. O pod do PGE alcanca o Sankhya direto? REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_egress', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const out = { tentativas: [] }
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
        client_id: limpo(cc.client_id),
        client_secret: limpo(cc.client_secret),
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (er) {
    out.erroCfg = String(er).slice(0, 120)
  }
  out.temCred = !!cred
  if (cred) {
    out.lenClientId = (cred.client_id || '').length
    out.lenClientSecret = (cred.client_secret || '').length
    out.lenXToken = (cred.x_token || '').length
    out.temUser = !!cred.user
  }
  // 1) POST /authenticate direto do pod
  try {
    const form =
      'grant_type=client_credentials&client_id=' +
      encodeURIComponent(cred.client_id || '') +
      '&client_secret=' +
      encodeURIComponent(cred.client_secret || '')
    const res = $http.send({
      url: cred.base_url + '/authenticate',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Token': cred.x_token || '',
      },
      body: form,
      timeout: 40,
    })
    out.tentativas.push({
      passo: 'authenticate',
      status: res.statusCode,
      corpo: String(res.body || '').slice(0, 260),
    })
  } catch (er) {
    out.tentativas.push({ passo: 'authenticate', excecao: String(er).slice(0, 200) })
  }
  return e.json(200, out)
})
