/** SONDA TEMPORARIA — 25/12/2026. Usuario da API + IP de saida + /login do pod. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_w2', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const out = {}
  let cc = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      try {
        cc = JSON.parse(cfg.getString('config') || '{}')
      } catch (_) {}
    }
  } catch (er) {
    out.erroCfg = String(er).slice(0, 120)
  }
  const limpo = function (v) {
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }
  const user = String(cc.user || '').trim()
  const pass = limpo(cc.password)
  const xt = limpo(cc.x_token) || limpo(cc.token)
  const cid = limpo(cc.client_id)
  const csec = limpo(cc.client_secret)
  out.base_url = limpo(cc.base_url) || 'https://api.sankhya.com.br'
  /** usuario: mostra so' o inicio, o resto e' mascarado — nao exponho credencial */
  out.usuario_configurado = user
    ? user.slice(0, 3) + '***' + (user.indexOf('@') >= 0 ? user.slice(user.indexOf('@')) : '')
    : null
  out.usuario_tamanho = user.length
  out.tem_senha = !!pass
  out.tem_x_token = !!xt
  out.x_token_tamanho = xt.length
  out.tem_client_id = !!cid
  out.client_id_tamanho = cid.length
  out.tem_client_secret = !!csec

  /* IP publico de saida do pod */
  try {
    const r = $http.send({ url: 'https://api.ipify.org?format=json', timeout: 20 })
    out.ip_saida = String(r.body || '').slice(0, 120)
  } catch (er) {
    out.ip_saida = 'falhou: ' + String(er).slice(0, 80)
  }

  /* /login com usuario/senha a partir do pod */
  if (user && pass) {
    try {
      const r = $http.send({
        url: out.base_url + '/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user, password: pass }),
        timeout: 40,
      })
      out.login_status = r.statusCode
      out.login_corpo = String(r.body || '').slice(0, 220)
    } catch (er) {
      out.login_erro = String(er).slice(0, 160)
    }
  } else {
    out.login = 'sem usuario/senha na config'
  }
  return e.json(200, out)
})
