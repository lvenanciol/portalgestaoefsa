/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/sql', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })
  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
  if (!edge) return e.json(502, { erro: 'sem edge' })
  let cred = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      const s = cfg.getString('config')
      if (s) cred = JSON.parse(s)
    }
  } catch (_) {}
  const limpo = function (v) {
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }
  const sql = String(e.request.url.query().get('sql') || '')
  if (!sql) return e.json(400, { erro: 'informe ?sql=' })
  const res = $http.send({
    url: edge,
    method: 'POST',
    timeout: 170,
    headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
    body: JSON.stringify({
      op: 'dbExplorer',
      empresa: 'casafruti',
      credenciais: {
        base_url: limpo(cred.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cred.x_token) || limpo(cred.token),
        user: String(cred.user || '').trim(),
        password: limpo(cred.password),
      },
      payload: {
        requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
      },
    }),
  })
  if (res.statusCode !== 200) return e.json(502, { erro: 'HTTP ' + res.statusCode })
  const d = res.json || {}
  const rb = (d.data && d.data.responseBody) || {}
  return e.json(200, { ok: true, rows: rb.rows || [] })
})
