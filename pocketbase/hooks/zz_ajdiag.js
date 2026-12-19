/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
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
          return s && s.indexOf('•') === -1 ? s : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    const rodar = function (sql) {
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
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 175,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 140) }
      }
    }
    /* quantos registros da base em 16/12 tem valor que NAO existe no TGFCUS? */
    const out = { amostra: [], conta: null }
    const alvo = [
      { cp: 18421, v: 102.70861 },
      { cp: 18440, v: 150.14 },
      { cp: 13632, v: 44.92 },
      { cp: 18439, v: 150.14 },
      { cp: 18444, v: 142.46 },
    ]
    for (const a of alvo) {
      const r = rodar(
        'SELECT COUNT(*) N FROM TGFCUS WHERE CODEMP=8 AND CODPROD=' +
          a.cp +
          " AND DTATUAL=TO_DATE('16/12/2026','DD/MM/YYYY') AND ABS(CUSSEMICM - " +
          a.v +
          ') < 0.01',
      )
      out.amostra.push([a.cp, a.v, r.erro ? r.erro : r.rows && r.rows[0] ? r.rows[0][0] : -1])
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
