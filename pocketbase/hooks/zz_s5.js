routerAdd(
  'GET',
  '/backend/v1/zz_s5',
  (e) => {
    if (!e.auth) return e.unauthorizedError('auth')
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    const rodar = function (sql, cred) {
      try {
        const body = {
          op: 'dbExplorer',
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }
        if (cred) {
          body.empresa = 'casafruti'
          body.credenciais = cred
        }
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify(body),
          timeout: 150,
        })
        if (res.statusCode !== 200) return { erro: 'edge ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 200) }
      }
    }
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
    const out = {}
    out.cols_par = rodar(
      "SELECT COLUMN_NAME FROM ALL_TAB_COLUMNS WHERE TABLE_NAME='TGFPAR' AND (COLUMN_NAME LIKE '%CGC%' OR COLUMN_NAME LIKE '%CNPJ%' OR COLUMN_NAME LIKE '%FANT%' OR COLUMN_NAME LIKE '%NOME%') ORDER BY COLUMN_NAME",
      null,
    )
    out.cols_par_ca = rodar(
      "SELECT COLUMN_NAME FROM ALL_TAB_COLUMNS WHERE TABLE_NAME='TGFPAR' AND (COLUMN_NAME LIKE '%CGC%' OR COLUMN_NAME LIKE '%CNPJ%' OR COLUMN_NAME LIKE '%FANT%' OR COLUMN_NAME LIKE '%NOME%') ORDER BY COLUMN_NAME",
      cred,
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
