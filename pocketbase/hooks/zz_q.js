/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/zzq',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const sql = String((e.requestInfo().query || {}).sql || '')
    if (!sql) return e.json(400, { ok: false })
    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      let cc = {}
      try {
        cc = JSON.parse(cfg.getString('config') || '{}')
      } catch (_) {}
      const limpo = function (v) {
        const t = String(v || '').trim()
        return t && t.indexOf('\u2022') === -1 ? t : ''
      }
      cred = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    } catch (_) {}
    if (!cred || !cred.x_token) return e.json(502, { ok: false, erro: 'sem credencial' })
    try {
      const res = $http.send({
        url: String($secrets.get('PGE_EDGE_URL') || ''),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-PGE-Secret': String($secrets.get('PGE_PROXY_SECRET') || ''),
        },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cred,
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
        timeout: 300,
      })
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      return e.json(200, {
        status: res.statusCode,
        rows: rb.rows || [],
        erro: rb.rows === undefined ? JSON.stringify(dd).slice(0, 250) : null,
      })
    } catch (ec) {
      return e.json(500, { erro: String(ec).slice(0, 150) })
    }
  },
  $apis.requireAuth(),
)
