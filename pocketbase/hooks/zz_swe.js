/** SONDA TEMPORARIA — 25/12/2026. A edge aceita ESCRITA? REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_swe', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const modo = String(q.modo || 'ping')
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
  const chamar = function (op, payload) {
    try {
      const res = $http.send({
        url: edgeE,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secE },
        body: JSON.stringify({ op: op, empresa: 'casafruti', credenciais: cred, payload: payload }),
        timeout: 60,
      })
      let js = null
      try {
        js = res.json
      } catch (_) {}
      return { status: res.statusCode, corpo: js || String(res.body).slice(0, 300) }
    } catch (er) {
      return { erro: String(er).slice(0, 140) }
    }
  }
  const out = {}
  if (modo === 'ping') {
    /* testa quais ops a edge conhece — payload invalido de proposito */
    out.semOp = chamar('', {})
    out.opInexistente = chamar('zzz_nao_existe', {})
    out.saveVazio = chamar('save', {})
  }
  return e.json(200, out)
})
