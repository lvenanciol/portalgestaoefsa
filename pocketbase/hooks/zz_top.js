/**
 * SONDA TEMPORARIA - nomes das TOPs que aparecem nas entradas.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-top',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const edge = $secrets.get('PGE_EDGE_URL') || ''
    const sec = $secrets.get('PGE_PROXY_SECRET') || ''
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    let cc = {}
    try {
      cc = JSON.parse(cfg.getString('config') || '{}')
    } catch (_) {}
    const limpo = function (v) {
      const s = String(v || '').trim()
      return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
    }
    const cred = {
      base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
      x_token: limpo(cc.x_token) || limpo(cc.token),
      user: String(cc.user || '').trim(),
      password: limpo(cc.password),
    }
    const sql =
      'SELECT DISTINCT T.CODTIPOPER, T.DESCROPER, T.TIPMOV, T.ATIVO ' +
      'FROM TGFTOP T WHERE T.CODTIPOPER IN (1200,1301,1350,1401,1403,1405,1406,1408,' +
      '1450,1459,1500,1502,1557,1558,1645,1646,1950,2003) ORDER BY T.CODTIPOPER'
    let rows = []
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cred,
          payload: {
            requestBody: {
              serviceName: 'DbExplorerSP.executeQuery',
              requestBody: { sql: sql },
            },
          },
        }),
        timeout: 170,
      })
      const dd = res.json || {}
      rows = ((dd.data && dd.data.responseBody) || {}).rows || []
    } catch (err) {
      return e.json(502, { ok: false, erro: String(err).slice(0, 140) })
    }
    return e.json(200, { ok: true, rows: rows, erro: null })
  },
  $apis.requireAuth(),
)
