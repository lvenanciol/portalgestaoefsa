/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/zzseq',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const q = e.requestInfo().query || {}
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
          const t = String(v || '').trim()
          return t && t.indexOf('\u2022') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) return e.json(502, { ok: false, erro: 'sem credencial' })
    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
    const sql = String(q.sql || '')
    if (!sql) return e.json(400, { ok: false, erro: 'falta sql' })
    try {
      const res = $http.send({
        url: edgeUrl,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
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
        ok: true,
        status: res.statusCode,
        rows: rb.rows || [],
        erro: rb.rows === undefined ? JSON.stringify(dd).slice(0, 300) : null,
      })
    } catch (ec) {
      return e.json(500, { ok: false, erro: String(ec).slice(0, 200) })
    }
  },
  $apis.requireAuth(),
)
